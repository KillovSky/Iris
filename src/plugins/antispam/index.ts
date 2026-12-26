// Plugin de detecção e bloqueio de spam com motor CEP integrado.

import { BasePlugin }             from '../base-plugin.js';
import { parseConfig }            from '../../utils/config.js';
import { SYSTEM_STREAMS }         from '../../cep/engine/cep-engine.js';
import type { PluginContext }      from '../../contracts/plugin.js';
import type { BaseEvent, EventSubscription } from '../../contracts/event-bus.js';
import type { MessageReceivedEvent }         from '../session/contracts.js';
import type { ISqlPlugin }         from '../sql/index.js';
import type { IPermissions }       from '../permissions/index.js';
import type { IGroupManager, ISession } from '../session/contracts.js';
import type { ICepPlugin }         from '../cep/index.js';
import type { IUniversalIndexer }  from '../indexer/index.js';
import type { IWindowedStream, WindowResult, Subscription } from '../../cep/contracts.js';

export type SpamAction = 'warn' | 'mute' | 'kick' | 'ban' | 'ignore';

export interface SpamDetectedEvent extends BaseEvent {
  readonly type:     'antispam:detected';
  readonly userId:   string;
  readonly chatId:   string;
  readonly action:   SpamAction;
  readonly count:    number;
  readonly windowMs: number;
}

interface AntispamCandidate {
  readonly event:   MessageReceivedEvent;
  readonly userId:  string;
  readonly chatId:  string;
  readonly isGroup: boolean;
  readonly key:     string;
}

interface AntispamConfig {
  maxMessages?:   number;
  windowMs?:      number;
  action?:        SpamAction;
  warnBeforeBan?: number;
  exemptIds?:     string[];
  allowPrivate?:  boolean;
}

export class AntispamPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/antispam',
    version:      '2.0.0',
    description:  'Detecção de spam via SlidingWindow CEP com pipeline declarativo',
    dependencies: ['iris/cep', 'iris/sql', 'iris/session', 'iris/permissions', 'iris/indexer'] as string[],
  } as const;

  readonly #subs:    EventSubscription[] = [];
  readonly #cepSubs: Subscription[]      = [];
  readonly #windows  = new Map<string, IWindowedStream<AntispamCandidate>>();
  readonly #warnings = new Map<string, number>();

  #cfg:       Required<AntispamConfig> = {} as Required<AntispamConfig>;
  #exemptIds: Set<string>              = new Set();

  #sql:    ISqlPlugin    | null = null;
  #perms:  IPermissions  | null = null;
  #groups: IGroupManager | null = null;
  #session: ISession     | null = null;
  #cep:    ICepPlugin    | null = null;
  #indexer: IUniversalIndexer | null = null;

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const { config: cfg } = parseConfig<AntispamConfig>(ctx.config, {
      maxMessages: 8, windowMs: 10_000, action: 'warn',
      warnBeforeBan: 3, exemptIds: [], allowPrivate: false,
    });

    this.#cfg = {
      maxMessages:   cfg.maxMessages   ?? 8,
      windowMs:      cfg.windowMs      ?? 10_000,
      action:        cfg.action        ?? 'warn',
      warnBeforeBan: cfg.warnBeforeBan ?? 3,
      exemptIds:     cfg.exemptIds     ?? [],
      allowPrivate:  cfg.allowPrivate  ?? false,
    };
    this.#exemptIds = new Set(this.#cfg.exemptIds);

    this.#cep    = ctx.services.get<ICepPlugin>('iris/cep');
    this.#sql    = ctx.services.get<ISqlPlugin>('iris/sql');
    this.#perms  = ctx.services.get<IPermissions>('iris/permissions');
    this.#groups = ctx.services.get<IGroupManager>('iris/session');
    this.#session = ctx.services.get<ISession>('iris/session');
    this.#indexer = ctx.services.get<IUniversalIndexer>('iris/indexer');

    ctx.logger.info('Anti-spam CEP inicializado.', {
      maxMessages: this.#cfg.maxMessages,
      windowMs:    this.#cfg.windowMs,
      action:      this.#cfg.action,
    });
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    const messagesStream = this.#cep!.engine.getStream<MessageReceivedEvent>(SYSTEM_STREAMS.MESSAGES);
    const sub = messagesStream.subscribe((event) => void this.#route(event, ctx));
    this.#cepSubs.push(sub);
    ctx.logger.info('Anti-spam CEP ativo.');
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    for (const s of this.#subs)    s.unsubscribe();
    for (const s of this.#cepSubs) s.cancel();
    this.#subs.length    = 0;
    this.#cepSubs.length = 0;
    for (const win of this.#windows.values()) {
      await win.flush().catch(() => undefined);
      win.dispose();
    }
    this.#windows.clear();
    this.#warnings.clear();
  }

  protected override async onDispose(): Promise<void> {
    this.#sql = this.#perms = this.#groups = this.#session = this.#cep = null;
  }

  async #route(event: MessageReceivedEvent, ctx: PluginContext): Promise<void> {
    const { message } = event;
    const userId      = message.sender.id;
    const chatId      = message.chat.id;
    const isGroup     = message.chat.isGroup;

    if (isGroup) {
      const group = await this.#sql?.groups.findById(chatId, 'default').catch(() => null);
      if (group?.antispam !== 1) return;
    } else if (!this.#cfg.allowPrivate) {
      return;
    }

    if (this.#exemptIds.has(userId)) return;
    if (this.#perms != null && await this.#perms.hasLevel(userId, 'moderator').catch(() => false)) return;

    const key       = `${chatId}:${userId}`;
    const win       = this.#getOrCreateWindow(key, ctx);
    const candidate: AntispamCandidate = { event, userId, chatId, isGroup, key };
    win.feed(candidate);
  }

  #getOrCreateWindow(key: string, ctx: PluginContext): IWindowedStream<AntispamCandidate> {
    const existing = this.#windows.get(key);
    if (existing != null) return existing;

    const engine     = this.#cep!.engine;
    const streamName = `iris:antispam:${key}`;

    let stream: ReturnType<typeof engine.getStream<AntispamCandidate>>;
    try {
      stream = engine.getStream<AntispamCandidate>(streamName);
    } catch {
      stream = engine.createStream<AntispamCandidate>(streamName);
    }
    void stream;

    const win = engine.window<AntispamCandidate>(streamName, {
      strategy: 'sliding',
      sizeMs:   this.#cfg.windowMs,
    });

    const subscription = win.onWindow((result) => void this.#evaluateWindow(result, ctx));
    this.#cepSubs.push(subscription);
    this.#windows.set(key, win);
    return win;
  }

  async #evaluateWindow(result: WindowResult<AntispamCandidate>, ctx: PluginContext): Promise<void> {
    if (result.count <= this.#cfg.maxMessages) return;

    const first = result.events[0];
    if (first == null) return;

    const { userId, chatId, isGroup, event } = first;
    const action = this.#cfg.action;

    await ctx.eventBus.emit<SpamDetectedEvent>({
      type: 'antispam:detected', timestamp: Date.now(),
      userId, chatId, action, count: result.count, windowMs: this.#cfg.windowMs,
    });

    ctx.logger.warn('Spam detectado via SlidingWindow CEP.', {
      userId, chatId, count: result.count,
      windowMs: `${result.window.endMs - result.window.startMs}ms`, action,
    });

    await this.#takeAction(action, event, userId, chatId, isGroup, ctx);
  }

  async #takeAction(
    action: SpamAction, event: MessageReceivedEvent,
    userId: string, chatId: string, isGroup: boolean, ctx: PluginContext,
  ): Promise<void> {
    const key = `${chatId}:${userId}`;
    void event;

    switch (action) {
      case 'warn': {
        const count     = (this.#warnings.get(key) ?? 0) + 1;
        this.#warnings.set(key, count);
        if (count >= this.#cfg.warnBeforeBan) {
          await this.#banUser(userId, chatId, isGroup, ctx);
          this.#warnings.delete(key);
          this.#windows.get(key)?.dispose();
          this.#windows.delete(key);
          return;
        }
        await ctx.eventBus.emit({
          type: 'antispam:warn-user', timestamp: Date.now(),
          userId, chatId, warnings: count, warnLimit: this.#cfg.warnBeforeBan,
        });
        // O evento acima não tem ouvinte: sem esta mensagem o usuário nunca saberia do aviso.
        await this.#notify(ctx, chatId, userId, 'antispam.warn_user', { warnings: count, limit: this.#cfg.warnBeforeBan });
        break;
      }
      case 'ban': {
        await this.#banUser(userId, chatId, isGroup, ctx);
        this.#windows.get(key)?.dispose();
        this.#windows.delete(key);
        this.#warnings.delete(key);
        break;
      }
      case 'kick': {
        if (isGroup && this.#groups != null) {
          await this.#groups.updateParticipants(chatId, [userId], 'remove').catch(
            (err) => { ctx.logger.error('Anti-spam: falha no kick.', { userId, error: String(err) }); },
          );
        }
        this.#windows.get(key)?.dispose();
        this.#windows.delete(key);
        break;
      }
      case 'mute': {
        if (isGroup && this.#indexer != null) {
          try {
            const mod = await this.#indexer.load('mute') as {
              muteUser?: (chatId: string, userId: string, durationMs: number, reason: string, by: string) => void;
            };
            mod.muteUser?.(chatId, userId, 10 * 60_000, 'Anti-spam automático', 'iris/antispam');
          } catch (err) {
            ctx.logger.error('Anti-spam: falha ao silenciar usuário.', { chatId, userId, error: String(err) });
          }
        }
        this.#windows.get(key)?.dispose();
        this.#windows.delete(key);
        break;
      }
      case 'ignore':
      default: break;
    }
  }

  /** Avisa o usuário na conversa, marcando-o. */
  async #notify(ctx: PluginContext, chatId: string, userId: string, key: string, vars: Record<string, string | number> = {}): Promise<void> {
    if (this.#session == null) return;
    try {
      const number = userId.split('@')[0] ?? userId;
      await this.#session.sendText(chatId, `@${number} ${ctx.i18n.t(key, vars)}`, { mentions: [userId] });
    } catch (err) {
      ctx.logger.warn('Anti-spam: não consegui enviar o aviso.', { userId, chatId, error: String(err) });
    }
  }

  async #banUser(userId: string, chatId: string, isGroup: boolean, ctx: PluginContext): Promise<void> {
    await this.#notify(ctx, chatId, userId, 'antispam.ban_user');
    if (this.#sql != null) {
      await this.#sql.users.update(userId, 'default', { ban: 1 }).catch(
        (err) => { ctx.logger.error('Anti-spam: falha ao banir no DB.', { userId, error: String(err) }); },
      );
      this.#perms?.invalidate(userId);
    }
    if (isGroup && this.#groups != null) {
      await this.#groups.updateParticipants(chatId, [userId], 'remove').catch(
        (err) => { ctx.logger.error('Anti-spam: falha ao remover banido.', { userId, error: String(err) }); },
      );
      ctx.logger.warn('Anti-spam: usuário banido e removido.', { userId, chatId });
    }
  }
}
