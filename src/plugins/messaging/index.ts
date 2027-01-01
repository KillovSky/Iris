// Plugin de despacho de mensagens e comandos com integração CEP.

import { BasePlugin }       from '../base-plugin.js';
import { MessagingDispatcher, type MessagingConfig } from './dispatcher.js';
import { parseConfig }         from '../../utils/config.js';
import { irisDisplay, ClassicLogger } from '../../core/display.js';
import type { IDisplay }              from '../../core/display.js';

function resolveDisplay(): IDisplay {
  if (irisDisplay.isActive) return irisDisplay;
  return ClassicLogger.getInstance();
}

import { SYSTEM_STREAMS }      from '../../cep/engine/cep-engine.js';
import type { PluginContext }   from '../../contracts/plugin.js';
import type { EventSubscription } from '../../contracts/event-bus.js';
import type { CommandReceivedEvent, MessageReceivedEvent } from '../session/contracts.js';
import type { IIndexer }    from '../indexer/index.js';
import type { ISession, IGroupManager } from '../session/contracts.js';
import type { ISqlPlugin }  from '../sql/index.js';
import type { IPermissions } from '../permissions/index.js';
import type { ICepPlugin }  from '../cep/index.js';
import type { Subscription } from '../../cep/contracts.js';
import { IrisConfigService } from '../../config/service.js';
import { formatError } from '../../utils/error-format.js';
import { background } from '../../utils/background.js';

export { MessagingDispatcher } from './dispatcher.js';
export type { MessagingConfig, DispatcherDeps, CommandExecutedEvent, CommandRejectedEvent, CooldownStore } from './dispatcher.js';

function jidUserPart(jid: string): string {
  const at      = jid.indexOf('@');
  const raw     = at >= 0 ? jid.slice(0, at) : jid;
  const noAgent = raw.split('_')[0] ?? raw;
  return (noAgent.split(':')[0] ?? noAgent);
}

export class MessagingPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/messaging',
    version:      '2.2.0',
    description:  'Pipeline de mensagens em 5 fases, com integração CEP para observabilidade',
    dependencies: ['iris/session', 'iris/sql'] as string[],
  };

  /** Modo ponte: exibe e contabiliza as mensagens, sem despachar comandos. */
  readonly #observeOnly: boolean;
  #sql: ISqlPlugin | null = null;

  readonly #subs:    EventSubscription[] = [];
  readonly #cepSubs: Subscription[]      = [];

  #dispatcher: MessagingDispatcher | null = null;
  #cfg:        MessagingConfig            = {};
  #groups:     IGroupManager | null       = null;
  #cep:        ICepPlugin    | null       = null;

  constructor({ observeOnly = false }: { observeOnly?: boolean } = {}) {
    super();
    this.#observeOnly = observeOnly;
    if (!observeOnly) this.meta.dependencies.push('iris/cep', 'iris/indexer', 'iris/permissions');
  }

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const cfgSvc = IrisConfigService.fromProvider(ctx.rawConfig);
    const global = cfgSvc.all();

    const { config: localCfg } = parseConfig(ctx.config, { tagAdmins: true, botJid: '' });

    this.#cfg = {
      commandsCooldown:     (global as Partial<typeof global>).commandsCooldown ?? 5_000,
      mediaCooldown:        (global as Partial<typeof global>).mediaCooldown ?? 120_000,
      ignoreSecurityChecks: global.ignoreSecurityChecks,
      botCommands:          global.botCommands,
      listenBroadcasts:     global.listenBroadcasts,
      listenPolls:          global.listenPolls,
      listenReactions:      global.listenReactions,
      allowEvents:          global.allowEvents,
      reactOnWork:          global.reactOnWork,
      secretKey:            global.secretKey,
      sendSER:              global.sendSER,
      ownerJids:            (global.owner as string[] | undefined) ?? [],
      warnLimit:            global.warnLimit,
      botJid:               (localCfg as { botJid?: string }).botJid ?? '',
      tagAdmins:            (localCfg as { tagAdmins?: boolean }).tagAdmins ?? true,
      pruneCooldownEvery:   300_000,
    } satisfies MessagingConfig;

    const session = ctx.services.get<ISession & IGroupManager>('iris/session');
    const sql     = ctx.services.get<ISqlPlugin>('iris/sql');

    this.#groups = session;
    this.#sql    = sql;

    const resolvedBotJid = session.botId ?? (localCfg as { botJid?: string }).botJid ?? '';
    this.#cfg = { ...this.#cfg, botJid: resolvedBotJid };
    if (this.#observeOnly) return;

    this.#cep     = ctx.services.get<ICepPlugin>('iris/cep');
    const indexer = ctx.services.get<IIndexer>('iris/indexer');
    const perms   = ctx.services.get<IPermissions>('iris/permissions');

    this.#dispatcher = new MessagingDispatcher(
      { indexer, session, groups: session, sql, perms, i18n: ctx.i18n },
      this.#cfg,
    );
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    this.#subs.push(
      ctx.eventBus.on<MessageReceivedEvent>(
        'message:received',
        (e) => { background(this.#bridge(e, ctx)); },
      ),
    );
    if (this.#observeOnly) return;

    this.#subs.push(
      ctx.eventBus.on<CommandReceivedEvent>(
        'message:command',
        (e) => { background(this.#route(e, ctx)); },
      ),
    );

    ctx.logger.info('MessagingPlugin CEP ativo.', {
      cooldownMs:      this.#cfg.commandsCooldown ?? 5_000,
      mediaCooldownMs: this.#cfg.mediaCooldown    ?? 120_000,
      reactOnWork:     this.#cfg.reactOnWork?.enable ?? false,
    });
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    for (const s of this.#subs)    s.unsubscribe();
    for (const s of this.#cepSubs) s.cancel();
    this.#subs.length    = 0;
    this.#cepSubs.length = 0;
  }

  protected override async onDispose(): Promise<void> {
    this.#dispatcher = null;
    this.#cep        = null;
  }

  // Bridge: EventBus → CEP streams

  /** Publica cada mensagem recebida nos streams CEP de sistema. */
  async #bridge(event: MessageReceivedEvent, ctx: PluginContext): Promise<void> {
    const engine = this.#cep?.engine;

    // Publica no stream CEP de mensagens (não bloqueia o pipeline principal)
    if (engine != null) {
      const msgStream = engine.getStream<MessageReceivedEvent>(SYSTEM_STREAMS.MESSAGES);
      msgStream.emit(event).catch((e: unknown) => {
        ctx.logger.error('Falha ao emitir evento no stream CEP de mensagens.', {
          stream:  SYSTEM_STREAMS.MESSAGES,
          command: event.message.command,
          userId:  event.message.sender.id,
          ...formatError(e),
        });
      });

      // Comandos também fluem no stream iris:commands para correlação downstream
      if (event.message.command != null) {
        const cmdStream = engine.getStream<MessageReceivedEvent>(SYSTEM_STREAMS.COMMANDS);
        cmdStream.emit(event).catch((e: unknown) => {
          ctx.logger.error('Falha ao emitir evento no stream CEP de comandos.', {
            stream:  SYSTEM_STREAMS.COMMANDS,
            command: event.message.command,
            userId:  event.message.sender.id,
            ...formatError(e),
          });
        });
      }
    }

    await this.#trackStats(event, ctx);
  }

  async #trackStats(event: MessageReceivedEvent, ctx: PluginContext): Promise<void> {
    const msg = event.message;

    try {
      const raw           = msg.raw as Record<string, unknown> | undefined;
      const msgObj        = (raw?.['message'] as Record<string, unknown> | undefined) ?? {};
      const rawType       = Object.keys(msgObj)[0] ?? 'conversation';
      const typeFormatted = rawType.replace(/Message$/, '');

      const rawFlags: string[] = [];
      if (msg.isBot)                    rawFlags.push('isBot');
      if (msg.hasMedia)                 rawFlags.push('isMedia');
      if (msg.mediaType === 'image')    rawFlags.push('isImage');
      if (msg.mediaType === 'video')    rawFlags.push('isVideo');
      if (msg.mediaType === 'audio')    rawFlags.push('isAudio');
      if (msg.mediaType === 'sticker')  rawFlags.push('isSticker');
      if (msg.mediaType === 'document') rawFlags.push('isDocument');
      if (msg.mediaType === 'gif')      rawFlags.push('isGif');
      if (msg.mediaType === 'viewOnce') rawFlags.push('isViewOnce');
      if (msg.mediaType === 'reaction') rawFlags.push('isReaction');
      if (msg.mediaType === 'contact')  rawFlags.push('isContact');
      if (msg.mediaType === 'location') rawFlags.push('isLocation');
      if (Boolean(msg.quotedMessage))   rawFlags.push('isQuoted');
      if (msg.isBotAdmin)               rawFlags.push('isBotAdmin');

      let resolvedGroupName = msg.chat.groupName;
      let botIsAdmin        = msg.isBotAdmin;
      if (msg.chat.isGroup && this.#groups != null) {
        try {
          const meta = await this.#groups.getGroupMetadata(msg.chat.id);
          resolvedGroupName ??= meta.subject;
          const botJid = this.#cfg.botJid ?? '';
          if (botJid !== "") {
            const bu = jidUserPart(botJid);
            botIsAdmin = meta.participants.some(
              (p) => p.admin !== null && (
                jidUserPart(p.id) === bu ||
                (p.lid != null && jidUserPart(p.lid) === bu) ||
                (p.phoneNumber != null && jidUserPart(p.phoneNumber) === bu)
              ),
            );
            if (botIsAdmin && !rawFlags.includes('isBotAdmin')) rawFlags.push('isBotAdmin');
            if (!botIsAdmin) {
              const idx = rawFlags.indexOf('isBotAdmin');
              if (idx >= 0) rawFlags.splice(idx, 1);
            }
          }
        } catch (e) {
          // Best-effort: metadados do grupo podem estar temporariamente indisponíveis
          // (rate limit, grupo saiu do cache). Não deve interromper o pipeline, mas
          // fica em 'debug' para permitir diagnosticar falhas recorrentes.
          ctx.logger.debug('Não foi possível resolver metadados do grupo para estatísticas.', {
            chatId: msg.chat.id,
            ...formatError(e),
          });
        }
      }

      const isOwner = (this.#cfg.ownerJids ?? []).some(
        (o) => jidUserPart(o) === jidUserPart(msg.sender.id),
      );

      resolveDisplay().logMessage({
        isCmd:     Boolean(msg.command),
        type:      typeFormatted,
        ...(msg.prefix  !== undefined ? { prefix:  msg.prefix  } : {}),
        ...(msg.command !== undefined ? { command: msg.command } : {}),
        ...(msg.body    !== undefined ? { body:    msg.body    } : {}),
        pushname:  (msg.sender.displayName ?? msg.sender.id.replace(/@.*/, '').split(':')[0]) ?? '',
        chatId:    msg.chat.id,
        senderNum: (msg.sender.id.replace(/@.*/, '').split(':')[0]) ?? '',
        platform:  msg.sender.platform,
        procTime:  ((Date.now() - msg.timestamp) / 1000).toFixed(3),
        time:      new Date(msg.timestamp).toLocaleTimeString(),
        isGroup:   msg.chat.isGroup,
        isOwner,
        isBotMsg:  msg.isBot,
        ...(msg.chat.isGroup && resolvedGroupName !== undefined
          ? { groupName: resolvedGroupName } : {}),
        ...(rawFlags.length > 0 ? { flags: rawFlags } : {}),
      });
    } catch (e) {
      // O painel visual nunca pode derrubar o pipeline de mensagens - mas uma falha
      // recorrente aqui indica um bug real no formatador do display, então registramos.
      ctx.logger.debug('Falha ao renderizar log visual da mensagem no display.', {
        chatId: event.message.chat.id,
        ...formatError(e),
      });
    }

    try {
      if (this.#sql == null) return;
      const key = msg.isBot
        ? 'messages.bot'
        : msg.chat.isGroup
          ? 'messages.groups'
          : 'messages.private';
      await this.#sql.stats.increment(key);
    } catch (e) {
      ctx.logger.debug('Falha ao incrementar estatística de mensagens.', {
        chatId: msg.chat.id,
        ...formatError(e),
      });
    }
  }

  async #route(event: CommandReceivedEvent, ctx: PluginContext): Promise<void> {
    if (this.#dispatcher == null) {
      ctx.logger.warn('MessagingPlugin: dispatcher não inicializado.', { command: event.command });
      return;
    }

    // Nota: filtros de pollUpdate/reaction/broadcast já são aplicados pela Fase 0
    // do dispatcher (MessagingDispatcher.#shouldSkipEvent). Não repetir aqui.

    // Erros de execução são emitidos no stream CEP iris:errors
    try {
      await this.#dispatcher.dispatch(event, ctx);
    } catch (err) {
      this.#cep?.engine.emitError(err, {
        command: event.command,
        userId:  event.message.sender.id,
      }).catch(() => { /* ignore secondary error */ });
      throw err;
    }
  }
}
