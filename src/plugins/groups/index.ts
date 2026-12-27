// Plugin de gerenciamento de grupos.

import { parseConfig } from '../../utils/config.js';

import { MessageGuard } from '../message-guard/index.js';
import { BasePlugin }         from '../base-plugin.js';
import type { PluginContext }  from '../../contracts/plugin.js';
import type { EventSubscription, BaseEvent } from '../../contracts/event-bus.js';
import type {
  MessageReceivedEvent,
  GroupParticipantJoinedEvent,
  GroupParticipantLeftEvent,
  IGroupManager,
  ISession,
} from '../session/contracts.js';
import type { ISqlPlugin }   from '../sql/index.js';
import type { IPermissions } from '../permissions/index.js';
import type { IUniversalIndexer } from '../indexer/index.js';
import { background } from '../../utils/background.js';

export interface MemberJoinedEvent extends BaseEvent {
  readonly type:         'group:member-joined';
  readonly userId:       string;
  readonly chatId:       string;
  readonly displayName?: string | undefined;
}

export interface MemberLeftEvent extends BaseEvent {
  readonly type:         'group:member-left';
  readonly userId:       string;
  readonly chatId:       string;
  readonly displayName?: string | undefined;
}

export interface AntilinkTriggeredEvent extends BaseEvent {
  readonly type:   'group:antilink-triggered';
  readonly userId: string;
  readonly chatId: string;
  readonly url:    string;
}

/** Regex para detecção de links de convite de grupo do WhatsApp (ex: chat.whatsapp.com/AbCdEf123). */
const URL_RE = /chat\.whatsapp\.(?:com|net)\/\S+/i;

function extractUrl(text: string): string | null {
  const m = URL_RE.exec(text);
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  return m != null ? (m[0] ?? null) : null;
}

interface GroupsConfig extends Record<string, unknown> {
  /** Lista de domínios permitidos mesmo com antilink ativo. */
  antilinkWhitelist?: string[];
}

/** Plugin de gerenciamento de grupos da Íris. */
export class GroupsPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/groups',
    version:      '2.0.0',
    description:  'Gerenciamento de grupos: welcome, farewell, antilink',
    dependencies: ['iris/sql', 'iris/session', 'iris/permissions', 'iris/indexer'] as string[],
  } as const;

  readonly #subs: EventSubscription[] = [];
  #cfg:     GroupsConfig  = {};
  #sql:     ISqlPlugin    | null = null;
  #perms:   IPermissions  | null = null;
  #session: ISession      | null = null;
  #groups:  IGroupManager | null = null;
  #indexer: IUniversalIndexer | null = null;

  // Ciclo de vida

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const { config: cfg } = parseConfig<GroupsConfig>(ctx.config, {
      antilinkWhitelist: [],
    });
    this.#cfg = cfg;

    // SessionPlugin implementa ISession + IGroupManager
    const sessionPlugin = ctx.services.get<ISession & IGroupManager>('iris/session');
    this.#sql     = ctx.services.get<ISqlPlugin>('iris/sql');
    this.#perms   = ctx.services.get<IPermissions>('iris/permissions');
    this.#session = sessionPlugin;
    this.#groups  = sessionPlugin;
    this.#indexer = ctx.services.get<IUniversalIndexer>('iris/indexer');

    ctx.logger.info('Plugin de grupos inicializado.');
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    this.#subs.push(
      ctx.eventBus.on<MessageReceivedEvent>(
        'message:received',
        (e) => { background(this.#checkAntilink(e, ctx)); },
      ),
      ctx.eventBus.on<MessageReceivedEvent>(
        'message:received',
        (e) => { background(this.#checkMute(e, ctx)); },
      ),
      ctx.eventBus.on<MessageReceivedEvent>(
        'message:received',
        (e) => { background(this.#checkQuarantine(e, ctx)); },
      ),
      ctx.eventBus.on<GroupParticipantJoinedEvent>(
        'group:participant-joined',
        (e) => { background(this.#sendWelcome(e.chatId, e.participantId, ctx)); },
      ),
      ctx.eventBus.on<GroupParticipantLeftEvent>(
        'group:participant-left',
        (e) => { background(this.#sendFarewell(e.chatId, e.participantId, ctx)); },
      ),
    );

    ctx.logger.info('Plugin de grupos ativo.');
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    for (const s of this.#subs) s.unsubscribe();
    this.#subs.length = 0;
  }

  protected override async onDispose(): Promise<void> {
    this.#sql     = null;
    this.#perms   = null;
    this.#session = null;
    this.#groups  = null;
    this.#indexer = null;
  }

  // Privado

  async #checkAntilink(event: MessageReceivedEvent, ctx: PluginContext): Promise<void> {
    if (this.#sql == null || this.#groups == null) return;
    const { message } = event;
    if (!message.chat.isGroup || message.body == null) return;

    const group = await this.#sql.groups.findById(message.chat.id);
    if (group == null || (group.ignore_group) === 1 || group.antilink === 0) return;

    // Admins e moderadores são isentos
    if (this.#perms != null && await this.#perms.hasLevel(message.sender.id, 'moderator')) return;

    const url = extractUrl(message.body);
    if (url == null) return;

    const whitelist = this.#cfg.antilinkWhitelist ?? [];
    if (whitelist.some((domain) => url.includes(domain))) return;

    const userId = message.sender.id;
    const chatId = message.chat.id;

    await ctx.eventBus.emit<AntilinkTriggeredEvent>({
      type: 'group:antilink-triggered', timestamp: Date.now(), userId, chatId, url,
    });

    ctx.logger.info('Antilink ativado.', { userId, chatId, url });

    // Deleta a mensagem via ISession (sem cast)
    if (this.#session != null) {
      try { await this.#session.deleteMessage(message); }
      catch { /* best-effort */ }
    }

    // Remove o usuário que violou a regra
    try {
      await this.#groups.updateParticipants(chatId, [userId], 'remove');
      ctx.logger.info('Antilink: usuário removido.', { userId, chatId });
    } catch (err) {
      ctx.logger.error('Antilink: falha ao remover usuário.', { userId, error: String(err) });
    }
  }

  async #checkMute(event: MessageReceivedEvent, ctx: PluginContext): Promise<void> {
    if (this.#indexer == null || this.#session == null) return;
    const { message } = event;
    if (!message.chat.isGroup) return;

    // Admins e moderadores nunca são silenciados pelo próprio bot
    if (this.#perms != null && await this.#perms.hasLevel(message.sender.id, 'moderator')) return;

    try {
      const mod = await this.#indexer.load('mute') as {
        isUserMuted?: (chatId: string, userId: string) => boolean;
      };
      if (typeof mod.isUserMuted !== 'function') return;
      if (!mod.isUserMuted(message.chat.id, message.sender.id)) return;

      await this.#session.deleteMessage(message);
      ctx.logger.debug('Mute: mensagem de usuário silenciado removida.', {
        userId: message.sender.id, chatId: message.chat.id,
      });
    } catch { /* best-effort — nunca deve quebrar o fluxo de mensagens */ }
  }

  /** `!quarentena` - remove mídia/link enviados por membros ainda dentro do período de quarentena. */
  async #checkQuarantine(event: MessageReceivedEvent, ctx: PluginContext): Promise<void> {
    if (this.#sql == null || this.#session == null) return;
    const { message } = event;
    if (!message.chat.isGroup) return;
    if (!message.hasMedia && extractUrl(message.body ?? '') == null) return;

    if (this.#perms != null && await this.#perms.hasLevel(message.sender.id, 'moderator')) return;

    try {
      const chatId = message.chat.id;
      const meta = await this.#sql.groups.getMeta(chatId);
      if (meta.quarantine?.enabled !== true) return;

      const expiresAt = meta.quarantine.active?.[message.sender.id];
      if (expiresAt == null || expiresAt <= Date.now()) return;

      await this.#session.deleteMessage(message);
      ctx.logger.info('Quarentena: mídia/link de novo membro removido.', {
        userId: message.sender.id, chatId,
      });
    } catch { /* best-effort — nunca deve quebrar o fluxo de mensagens */ }
  }

  async #sendWelcome(chatId: string, userId: string, ctx: PluginContext): Promise<void> {
    if (this.#sql == null || this.#session == null || this.#indexer == null) return;
    const group = await this.#sql.groups.findById(chatId);
    if (group == null || (group.ignore_group) === 1 || group.welcome === 0) return;
    if (!MessageGuard.requestAllowedSend(chatId, 'join_farewell', group as unknown as Record<string, unknown>)) return;

    try {
      // Delega ao módulo handlers via Indexer - zero acoplamento direto
      const mod = await this.#indexer.load('handlers') as {
        onJoin?: (ctx: unknown, event: unknown) => Promise<void>;
      };
      if (typeof mod.onJoin === 'function') {
        const groupMeta = await this.#groups?.getGroupMetadata(chatId).catch(() => null);
        await mod.onJoin(
          { session: this.#session, sql: this.#sql, i18n: ctx.i18n, logger: ctx.logger, indexer: this.#indexer },
          { chatId, participants: [userId], action: 'add', groupName: groupMeta?.subject ?? chatId },
        );
      } else {
        // Fallback: busca resposta aleatória no banco de diálogos antes do i18n estático
        const groupMeta  = await this.#groups?.getGroupMetadata(chatId).catch(() => null);
        const groupName  = groupMeta?.subject ?? chatId;
        const userName   = `+${userId.replace(/@.*/, '')}`;
        const dbResponse = await this.#sql.dialogues.getPluginDialogue('greets', 'welcome', 'pt-BR');
        const text = (dbResponse ?? ctx.i18n.t('groups.welcome', { name: userName, group: groupName }))
          .replace('{{name}}', userName)
          .replace('{{group}}', groupName);
        await this.#session.sendText(chatId, text, { mentions: [userId] });
      }
    } catch (err) {
      ctx.logger.warn('GroupsPlugin.#sendWelcome: erro.', { chatId, userId, error: String(err) });
    }
  }

  async #sendFarewell(chatId: string, userId: string, ctx: PluginContext): Promise<void> {
    if (this.#sql == null || this.#session == null || this.#indexer == null) return;
    const group = await this.#sql.groups.findById(chatId);
    if (group == null || (group.ignore_group) === 1 || group.farewell === 0) return;
    if (!MessageGuard.requestAllowedSend(chatId, 'join_farewell', group as unknown as Record<string, unknown>)) return;

    try {
      const mod = await this.#indexer.load('handlers') as {
        onLeave?: (ctx: unknown, event: unknown) => Promise<void>;
      };
      if (typeof mod.onLeave === 'function') {
        const groupMeta = await this.#groups?.getGroupMetadata(chatId).catch(() => null);
        await mod.onLeave(
          { session: this.#session, sql: this.#sql, i18n: ctx.i18n, logger: ctx.logger, indexer: this.#indexer },
          { chatId, participants: [userId], action: 'remove', groupName: groupMeta?.subject ?? chatId },
        );
      } else {
        const groupMeta  = await this.#groups?.getGroupMetadata(chatId).catch(() => null);
        const groupName  = groupMeta?.subject ?? chatId;
        const userName   = `+${userId.replace(/@.*/, '')}`;
        const dbResponse = await this.#sql.dialogues.getPluginDialogue('greets', 'goodbye', 'pt-BR');
        const text = (dbResponse ?? ctx.i18n.t('groups.farewell', { name: userName, group: groupName }))
          .replace('{{name}}', userName)
          .replace('{{group}}', groupName);
        await this.#session.sendText(chatId, text);
      }
    } catch (err) {
      ctx.logger.warn('GroupsPlugin.#sendFarewell: erro.', { chatId, userId, error: String(err) });
    }
  }
}
