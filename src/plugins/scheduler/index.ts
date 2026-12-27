// Plugin de agendamento de tarefas da Íris.

import { randomUUID }            from 'node:crypto';
import { BasePlugin }            from '../base-plugin.js';
import { parseConfig }           from '../../utils/config.js';
import type { PluginContext }    from '../../contracts/plugin.js';
import type { BaseEvent } from '../../contracts/event-bus.js';
import type { ISqlPlugin }       from '../sql/index.js';
import { background } from '../../utils/background.js';

/** Tipos de ação que o scheduler suporta. */
export type ScheduledActionType =
  | 'unban'        // desbanir usuário após tempo
  | 'unmute-group' // desbloquear grupo após tempo
  | 'reminder'     // lembrete de mensagem
  | 'giveaway-end' // encerrar sorteio
  | 'custom';      // payload livre

export interface ScheduleOptions {
  readonly type:      ScheduledActionType;
  readonly targetId:  string;
  readonly chatId:    string;
  /** Payload livre serializado como JSON. */
  readonly payload?:  Record<string, unknown>;
  /** Quando executar (timestamp ms ou delay em ms a partir de agora). */
  readonly executeAt: number;
}

export interface ScheduledAction {
  readonly id:          string;
  readonly type:        ScheduledActionType;
  readonly targetId:    string;
  readonly chatId:      string;
  readonly payload:     Record<string, unknown>;
  readonly executeAt:   number;
  readonly createdAt:   number;
}

export interface ScheduledActionFiredEvent extends BaseEvent {
  readonly type:   'scheduler:fired';
  readonly action: ScheduledAction;
}

export interface ScheduledActionAddedEvent extends BaseEvent {
  readonly type:   'scheduler:added';
  readonly action: ScheduledAction;
}

/** Contrato público do SchedulerPlugin. */
export interface IScheduler {
  /** Agenda uma nova ação. */
  schedule(opts: ScheduleOptions): Promise<string>;
  /** Cancela uma ação agendada pelo ID. */
  cancel(id: string): Promise<boolean>;
  /** Lista ações agendadas pendentes. */
  pending(targetId?: string): Promise<ScheduledAction[]>;
  /** Executa imediatamente todas as ações vencidas. */
  tick(): Promise<number>;
}

interface SchedulerConfig {
  /** Intervalo de verificação em ms. */
  tickIntervalMs?: number;
  /** Máx. ações por tick. */
  maxPerTick?:     number;
}

export class SchedulerPlugin extends BasePlugin implements IScheduler {
  readonly meta = {
    id:           'iris/scheduler',
    version:      '2.0.0',
    description:  'Agendamento persistido de ações com execução automática',
    dependencies: ['iris/sql'] as string[],
  } as const;

  #sql:    ISqlPlugin | null = null;
  #timer:  ReturnType<typeof setInterval> | null = null;
  #ctx:    { logger: PluginContext['logger']; eventBus: PluginContext['eventBus']; i18n: PluginContext['i18n'] } | null = null;
  #cfg = { tickIntervalMs: 60_000, maxPerTick: 50 };

  // Ciclo de vida

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const { config } = parseConfig<SchedulerConfig>(ctx.config, { tickIntervalMs: 60_000, maxPerTick: 50 });
    this.#cfg = config as Required<SchedulerConfig>;
    this.#sql = ctx.services.get<ISqlPlugin>('iris/sql');
    this.#ctx = { logger: ctx.logger, eventBus: ctx.eventBus, i18n: ctx.i18n };

    // Garante a tabela de ações agendadas
    await this.#ensureTable();
    ctx.logger.info(ctx.i18n.t('scheduler.init', { interval: String(this.#cfg.tickIntervalMs) }));
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    this.#timer = setInterval(() => { background(this.tick()); }, this.#cfg.tickIntervalMs);
    ctx.logger.info(ctx.i18n.t('scheduler.active'));
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    if (this.#timer !== null) { clearInterval(this.#timer); this.#timer = null; }
  }

  protected override async onDispose(): Promise<void> {
    this.#sql = null;
    this.#ctx = null;
  }

  // IScheduler

  async schedule(opts: ScheduleOptions): Promise<string> {
    const id        = randomUUID();
    const now       = Date.now();
    const executeAt = opts.executeAt <= now + 86_400_000 * 365
      ? opts.executeAt  // se parece timestamp absoluto
      : now + opts.executeAt; // se é delay relativo

    const action: ScheduledAction = {
      id, type: opts.type, targetId: opts.targetId,
      chatId: opts.chatId, payload: opts.payload ?? {},
      executeAt, createdAt: now,
    };

    await this.#sql!.general.execute(
      `INSERT OR IGNORE INTO scheduled_actions (id, action_type, target_id, chat_id, payload, execute_at, executed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [id, action.type, action.targetId, action.chatId,
       JSON.stringify(action.payload), Math.floor(executeAt / 1_000), Math.floor(now / 1_000)],
    );

    await this.#ctx!.eventBus.emit<ScheduledActionAddedEvent>({
      type: 'scheduler:added', timestamp: now, action,
    });

    return id;
  }

  async cancel(id: string): Promise<boolean> {
    const existing = await this.#sql!.general.queryOne<{ id: string }>(
      'SELECT id FROM scheduled_actions WHERE id = ? AND executed = 0', [id],
    );
    if (existing == null) return false;
    await this.#sql!.general.execute(
      'UPDATE scheduled_actions SET executed = 1 WHERE id = ?', [id],
    );
    return true;
  }

  async pending(targetId?: string): Promise<ScheduledAction[]> {
    const now = Math.floor(Date.now() / 1_000);
    const rows = targetId != null
      ? await this.#sql!.general.query<RawAction>(
          'SELECT * FROM scheduled_actions WHERE executed = 0 AND execute_at > ? AND target_id = ?',
          [now, targetId],
        )
      : await this.#sql!.general.query<RawAction>(
          'SELECT * FROM scheduled_actions WHERE executed = 0 AND execute_at > ?',
          [now],
        );

    return rows.map(toAction);
  }

  async tick(): Promise<number> {
    if (this.#sql == null || this.#ctx == null) return 0;

    const now  = Math.floor(Date.now() / 1_000);
    const rows = await this.#sql.general.query<RawAction>(
      `SELECT * FROM scheduled_actions WHERE executed = 0 AND execute_at <= ? LIMIT ?`,
      [now, this.#cfg.maxPerTick],
    );

    let fired = 0;
    for (const row of rows) {
      try {
        const action = toAction(row);
        await this.#sql.general.execute(
          'UPDATE scheduled_actions SET executed = 1 WHERE id = ?', [action.id],
        );
        await this.#ctx.eventBus.emit<ScheduledActionFiredEvent>({
          type: 'scheduler:fired', timestamp: Date.now(), action,
        });
        fired++;
      } catch (err) {
        this.#ctx.logger.error(this.#ctx.i18n.t('scheduler.tick_error', { error: String(err) }));
      }
    }

    if (fired > 0) {
      this.#ctx.logger.debug(this.#ctx.i18n.t('scheduler.ticked', { count: String(fired) }));
    }

    return fired;
  }

  // Privado

  async #ensureTable(): Promise<void> {
    await this.#sql!.general.execute(`
      CREATE TABLE IF NOT EXISTS scheduled_actions (
        id          TEXT    PRIMARY KEY NOT NULL,
        action_type TEXT    NOT NULL,
        target_id   TEXT    NOT NULL,
        chat_id     TEXT    NOT NULL,
        payload     TEXT    NOT NULL DEFAULT '{}',
        execute_at  INTEGER NOT NULL,
        executed    INTEGER NOT NULL DEFAULT 0 CHECK (executed IN (0, 1)),
        created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
      )
    `);
    await this.#sql!.general.execute(
      `CREATE INDEX IF NOT EXISTS idx_sched_exec ON scheduled_actions (execute_at, executed)`,
    );
  }
}

interface RawAction {
  id:          string;
  action_type: string;
  target_id:   string;
  chat_id:     string;
  payload:     string;
  execute_at:  number;
  created_at:  number;
}

function toAction(row: RawAction): ScheduledAction {
  let payload: Record<string, unknown> = {};
  try { payload = JSON.parse(row.payload) as Record<string, unknown>; } catch { /* empty */ }
  return {
    id:        row.id,
    type:      row.action_type as ScheduledActionType,
    targetId:  row.target_id,
    chatId:    row.chat_id,
    payload,
    executeAt: row.execute_at * 1_000,
    createdAt: row.created_at * 1_000,
  };
}