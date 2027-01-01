// Watchdog da Íris - detecta travamentos e reconexões necessárias.
import { existsSync }    from 'node:fs';
import { env as processEnv, memoryUsage } from 'node:process';
import { BasePlugin }   from '../base-plugin.js';
import { pluginSettings } from '../../utils/plugin-config.js';
import { irisDisplay, ClassicLogger } from '../../core/display.js';
import type { IDisplay }              from '../../core/display.js';

function resolveDisplay(): IDisplay {
  if (irisDisplay.isActive) return irisDisplay;
  return ClassicLogger.getInstance();
}
import type { PluginContext } from '../../contracts/plugin.js';
import type { EventSubscription } from '../../contracts/event-bus.js';
import type { MessageReceivedEvent, SessionConnectedEvent, SessionDisconnectedEvent } from '../session/contracts.js';

interface WatchdogConfig {
  enabled:           boolean;
  heartbeatMs:       number;
  idleAlertMinutes:  number;
  memAlertMb:        number;
  autoRestartMs:     number;
  autoRestart:       boolean | 'auto';
}

const DEFAULTS: WatchdogConfig = {
  enabled:          true,
  heartbeatMs:      30_000,
  idleAlertMinutes: 30,
  memAlertMb:       512,
  autoRestartMs:    300_000,
  autoRestart:      'auto',
};

/**
 * `true` se o processo parece rodar sob um supervisor que o reinicia: PM2, systemd, Docker,
 * Kubernetes, ou `IRIS_SUPERVISED=1` para quem usa outro (supervisord, runit...).
 */
export function isSupervised(env: Readonly<Record<string, string | undefined>> = processEnv, fileExists: (path: string) => boolean = existsSync): boolean {
  if (env['IRIS_SUPERVISED'] === '1' || env['IRIS_SUPERVISED'] === 'true') return true;
  if (env['PM2_HOME'] != null || env['pm_id'] != null) return true;
  if (env['INVOCATION_ID'] != null || env['JOURNAL_STREAM'] != null) return true;
  if (env['KUBERNETES_SERVICE_HOST'] != null || env['container'] != null) return true;
  return fileExists('/.dockerenv');
}

export class WatchdogPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/watchdog',
    version:      '2.2.0',
    description:  'Monitoramento de saúde: heartbeat, idle, memória e reconexão automática',
    dependencies: [] as string[],
  } as const;

  readonly #subs: EventSubscription[] = [];
  #heartbeatTimer:    ReturnType<typeof setInterval> | null = null;
  #disconnectedTimer: ReturnType<typeof setTimeout>  | null = null;
  #lastMessageAt      = Date.now();
  #connected          = false;
  #idleAlertSent      = false;
  #cfg!: WatchdogConfig;
  readonly #exit: (code: number) => void;
  readonly #supervised: () => boolean;

  constructor(options: { exit?: (code: number) => void; supervised?: () => boolean } = {}) {
    super();
    this.#exit = options.exit ?? ((code) => process.exit(code));
    this.#supervised = options.supervised ?? (() => isSupervised());
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    const slice = pluginSettings(ctx, 'iris/watchdog');
    const raw   = (slice['watchdog'] ?? slice) as Partial<WatchdogConfig>;
    this.#cfg = { ...DEFAULTS, ...raw };

    if (!this.#cfg.enabled) {
      ctx.logger.info('Watchdog desabilitado via config.');
      return;
    }

    // Track connection state
    this.#subs.push(
      ctx.eventBus.on<SessionConnectedEvent>('session:connected', () => {
        this.#connected = true;
        this.#lastMessageAt = Date.now();
        this.#idleAlertSent = false;
        if (this.#disconnectedTimer != null) {
          clearTimeout(this.#disconnectedTimer);
          this.#disconnectedTimer = null;
        }
        ctx.logger.debug('Watchdog: sessão conectada.');
      }),

      // Qualquer mensagem recebida zera o relógio de ociosidade.
      ctx.eventBus.on<MessageReceivedEvent>('message:received', () => { this.touchLastMessage(); }),

      ctx.eventBus.on<SessionDisconnectedEvent>('session:disconnected', (event) => {
        this.#connected = false;
        ctx.logger.warn('Watchdog: sessão desconectada.', { reason: event.reason, willReconnect: event.willReconnect });

        // Sempre arma o auto-restart, mesmo quando o Baileys informa que vai
        // tentar reconectar sozinho - se essa tentativa travar ou falhar
        // silenciosamente sem nunca emitir 'session:connected', o watchdog
        // ainda precisa agir. O timer é cancelado no handler de 'connected'.
        if (this.#disconnectedTimer != null) clearTimeout(this.#disconnectedTimer);
        this.#disconnectedTimer = setTimeout(() => {
          const mayRestart = this.#cfg.autoRestart === true || (this.#cfg.autoRestart === 'auto' && this.#supervised());
          if (!mayRestart) {
            ctx.logger.error('Watchdog: sem reconexão após o timeout, mas o processo não é supervisionado, então não será reiniciado. '
              + 'Use PM2/systemd/Docker ou defina watchdog.autoRestart: true.', { timeoutMs: this.#cfg.autoRestartMs });
            return;
          }
          ctx.logger.error('Watchdog: sem reconexão após timeout — reiniciando processo.', {
            timeoutMs: this.#cfg.autoRestartMs,
          });
          resolveDisplay().logSystem({
            level: 'error',
            scope: 'watchdog',
            message: `Auto-restart após ${this.#cfg.autoRestartMs / 1000}s sem reconexão`,
          });
          this.#exit(1); // Deixa PM2/systemd/Docker reiniciar
        }, this.#cfg.autoRestartMs);
      }),
    );

    // Heartbeat timer
    this.#heartbeatTimer = setInterval(() => {
      this.#tick(ctx);
    }, this.#cfg.heartbeatMs).unref();

    ctx.logger.info('Watchdog ativo.', {
      heartbeatMs:      this.#cfg.heartbeatMs,
      idleAlertMinutes: this.#cfg.idleAlertMinutes,
      memAlertMb:       this.#cfg.memAlertMb,
    });
  }

  #tick(ctx: PluginContext): void {
    const now     = Date.now();
    const mem     = memoryUsage();
    const heapMb  = Math.round(mem.heapUsed / 1_048_576);
    const rssMb   = Math.round(mem.rss       / 1_048_576);

    // Alerta de memória
    if (heapMb >= this.#cfg.memAlertMb) {
      ctx.logger.warn('Watchdog: heap alto.', { heapMb, rssMb, threshold: this.#cfg.memAlertMb });
      resolveDisplay().logSystem({
        level:   'warn',
        scope:   'watchdog',
        message: `Heap alto: ${heapMb}MB / ${this.#cfg.memAlertMb}MB limite`,
      });
    }

    // Alerta de idle
    if (this.#connected && !this.#idleAlertSent) {
      const idleMs  = now - this.#lastMessageAt;
      const idleLimitMs = this.#cfg.idleAlertMinutes * 60_000;
      if (idleMs > idleLimitMs) {
        this.#idleAlertSent = true;
        ctx.logger.warn('Watchdog: sem mensagens por muito tempo.', {
          idleMinutes: Math.round(idleMs / 60_000),
          threshold:   this.#cfg.idleAlertMinutes,
        });
        resolveDisplay().logSystem({
          level:   'warn',
          scope:   'watchdog',
          message: `Idle: sem mensagens há ${Math.round(idleMs / 60_000)} min`,
        });
      }
    }

    ctx.logger.debug('Watchdog heartbeat OK.', { heapMb, connected: this.#connected });
  }

  /** Chamado pelo MessagingPlugin a cada mensagem recebida. */
  touchLastMessage(): void {
    this.#lastMessageAt = Date.now();
    this.#idleAlertSent = false;
  }

  protected override async onStop(): Promise<void> {
    this.#cleanup();
  }

  protected override async onDispose(): Promise<void> {
    this.#cleanup();
  }

  #cleanup(): void {
    if (this.#heartbeatTimer != null)    clearInterval(this.#heartbeatTimer);
    if (this.#disconnectedTimer != null) clearTimeout(this.#disconnectedTimer);
    for (const s of this.#subs)  s.unsubscribe();
    this.#subs.length = 0;
  }
}
