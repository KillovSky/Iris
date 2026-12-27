// Eventos de raridade.

import { MessageGuard } from '../message-guard/index.js';
import { BasePlugin }        from '../base-plugin.js';
import { parseConfig }       from '../../utils/config.js';
import type { PluginContext } from '../../contracts/plugin.js';
import type { BaseEvent }    from '../../contracts/event-bus.js';
import type { ISqlPlugin }   from '../sql/index.js';
import type { ISession, IGroupManager } from '../session/contracts.js';
import { background } from '../../utils/background.js';

export type EventResourceType = 'xp' | 'coin' | 'rubi' | 'diamond';

export interface IrisEventDef {
  readonly name:       string;
  readonly rarity:     number;   // 0–100 - threshold cumulativo
  readonly multiplier: number;
  readonly durationMs: number;
  readonly emoji:      string;
  readonly color:      string;   // para i18n / anúncios
}

export interface ActiveEvent {
  readonly index:      number;
  readonly name:       string;
  readonly type:       EventResourceType;
  readonly multiplier: number;
  readonly startedAt:  number;
  readonly endsAt:     number;
}

/** Emitido quando um novo evento começa. */
export interface EventStartedEvent extends BaseEvent {
  readonly type:       'iris-event:started';
  readonly event:      ActiveEvent;
}

/** Emitido quando um evento termina. */
export interface EventEndedEvent extends BaseEvent {
  readonly type:       'iris-event:ended';
  readonly event:      ActiveEvent;
}

/** Contrato público exposto via ctx.services.get('iris/events'). */
export interface IEventsPlugin {
  /** Retorna o evento ativo no momento, ou null se não houver. */
  getActiveEvent(): ActiveEvent | null;

  /** Aplica o multiplicador do evento ativo sobre um valor base. */
  applyMultiplier(resource: EventResourceType, base: number): number;

  /** Retorna true se houver evento ativo para o recurso informado. */
  hasEventFor(resource: EventResourceType): boolean;
}

const EVENT_CATALOG: readonly IrisEventDef[] = Object.freeze([
  {
    name:       '[LEGENDARY EVENT]',
    rarity:     5,
    multiplier: 5.0,
    durationMs: 30 * 60_000,
    emoji:      '🌟',
    color:      'DOURADO',
  },
  {
    name:       '[EPIC EVENT]',
    rarity:     15,
    multiplier: 3.0,
    durationMs: 40 * 60_000,
    emoji:      '💜',
    color:      'ROXO',
  },
  {
    name:       '[RARE EVENT]',
    rarity:     25,
    multiplier: 2.0,
    durationMs: 60 * 60_000,
    emoji:      '💙',
    color:      'AZUL',
  },
  {
    name:       '[UNCOMMON EVENT]',
    rarity:     75,
    multiplier: 1.5,
    durationMs: 90 * 60_000,
    emoji:      '💚',
    color:      'VERDE',
  },
  {
    name:       '[COMMON EVENT]',
    rarity:     100,
    multiplier: 1.3,
    durationMs: 120 * 60_000,
    emoji:      '⚪',
    color:      'BRANCO',
  },
] as const);

/** Tipos de recurso disponíveis para sorteio. */
const RESOURCE_POOL: readonly EventResourceType[] = Object.freeze([
  'xp', 'coin', 'rubi', 'diamond',
]);

// Labels de recurso para anúncio em PT-BR
const RESOURCE_LABEL: Record<EventResourceType, string> = {
  xp:      'XP ✨',
  coin:    'Moedas 🪙',
  rubi:    'Rubis 💎',
  diamond: 'Diamantes 💠',
};

interface EventsConfig extends Record<string, unknown> {
  /** Habilitar o sistema de eventos. */
  enable?:    boolean;
  /** Intervalo entre o fim de um evento e o início do próximo (ms). */
  cooldownMs?: number;
  /** Delay máximo aleatório adicionado ao cooldown para evitar previsibilidade (ms). */
  jitterMs?:  number;
}

interface EventRow {
  id:              string;
  server:          string;
  active:          number;
  event_index:     number;
  event_name:      string;
  event_type:      string;
  multiplier:      number;
  started_at:      number;
  ends_at:         number;
  last_index:      number;
  last_name:       string;
  last_type:       string;
  last_started:    number;
  notified_groups: string;
}

export class EventsPlugin extends BasePlugin implements IEventsPlugin {
  readonly meta = {
    id:           'iris/events',
    version:      '2.0.0',
    description:  'Sistema de eventos de raridade com multiplicadores de recursos',
    dependencies: ['iris/sql', 'iris/session'] as string[],
  } as const;

  #cfg:     Required<EventsConfig>             = { enable: true, cooldownMs: 300_000, jitterMs: 600_000 };
  #sql:     ISqlPlugin | null                  = null;
  #session: (ISession & IGroupManager) | null  = null;
  #timer:   ReturnType<typeof setTimeout> | null = null;
  #active:  ActiveEvent | null                 = null;

  // Ciclo de vida

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const { config } = parseConfig<EventsConfig>(ctx.config, {
      enable:     true,
      cooldownMs: 300_000,
      jitterMs:   600_000,
    });
    this.#cfg     = config as Required<EventsConfig>;
    this.#sql     = ctx.services.get<ISqlPlugin>('iris/sql');
    this.#session = ctx.services.get<ISession & IGroupManager>('iris/session');

    // Registra este plugin no ServiceRegistry para outros plugins usarem
    ctx.services.register('iris/events', this);

    await this.#ensureSchema();
    await this.#restoreState(ctx);

    ctx.logger.info('Sistema de eventos inicializado.', {
      enable:     this.#cfg.enable,
      cooldownMs: this.#cfg.cooldownMs,
      active:     this.#active !== null,
    });
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    if (!this.#cfg.enable) {
      ctx.logger.info('Sistema de eventos desabilitado por configuração.');
      return;
    }
    ctx.logger.info('Sistema de eventos ativo.');
    await this.#scheduleNext(ctx);
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    this.#cancelTimer();
  }

  protected override async onDispose(): Promise<void> {
    this.#cancelTimer();
    this.#active  = null;
    this.#sql     = null;
    this.#session = null;
  }

  // IEventsPlugin

  getActiveEvent(): ActiveEvent | null {
    return this.#active;
  }

  applyMultiplier(resource: EventResourceType, base: number): number {
    if (this.#active == null || this.#active.type !== resource) return base;
    return Math.floor(base * this.#active.multiplier);
  }

  hasEventFor(resource: EventResourceType): boolean {
    return this.#active !== null && this.#active.type === resource;
  }

  // Schema da tabela

  /** Cria a tabela iris_events se ainda não existir no banco general. */
  async #ensureSchema(): Promise<void> {
    if (this.#sql == null) return;
    await this.#sql.general.execute(`
      CREATE TABLE IF NOT EXISTS iris_events (
        id              TEXT    NOT NULL PRIMARY KEY DEFAULT 'global',
        server          TEXT    NOT NULL DEFAULT 'default',
        active          INTEGER NOT NULL DEFAULT 0,
        event_index     INTEGER NOT NULL DEFAULT 0,
        event_name      TEXT    NOT NULL DEFAULT '',
        event_type      TEXT    NOT NULL DEFAULT 'xp',
        multiplier      REAL    NOT NULL DEFAULT 1.0,
        started_at      INTEGER NOT NULL DEFAULT 0,
        ends_at         INTEGER NOT NULL DEFAULT 0,
        last_index      INTEGER NOT NULL DEFAULT 0,
        last_name       TEXT    NOT NULL DEFAULT '',
        last_type       TEXT    NOT NULL DEFAULT '',
        last_started    INTEGER NOT NULL DEFAULT 0,
        notified_groups TEXT    NOT NULL DEFAULT '[]'
      )
    `);
  }

  // Restauração de estado

  /** Tenta restaurar um evento que estava ativo antes do bot reiniciar. */
  async #restoreState(ctx: PluginContext): Promise<void> {
    if (this.#sql == null) return;
    try {
      const row = await this.#sql.general.queryOne<EventRow>(
        `SELECT * FROM iris_events WHERE id = 'global' AND active = 1`,
        [],
      );
      if (row == null) return;

      const now = Date.now();
      if (row.ends_at <= now) {
        // Evento expirou enquanto o bot estava offline - encerra silenciosamente
        await this.#persistEnd(row);
        ctx.logger.info('Evento expirado detectado e encerrado.', { name: row.event_name });
        return;
      }

      const def = EVENT_CATALOG[row.event_index];
      if (def == null) return;

      this.#active = Object.freeze({
        index:      row.event_index,
        name:       row.event_name,
        type:       row.event_type as EventResourceType,
        multiplier: row.multiplier,
        startedAt:  row.started_at,
        endsAt:     row.ends_at,
      });

      ctx.logger.info('Evento restaurado após reinicialização.', {
        name:      this.#active.name,
        type:      this.#active.type,
        remainsMs: this.#active.endsAt - now,
      });
    } catch (err) {
      ctx.logger.warn('Falha ao restaurar estado de eventos.', { error: String(err) });
    }
  }

  // Ciclo principal

  /** Agenda o próximo ciclo, respeitando evento ativo + cooldown + jitter. */
  async #scheduleNext(ctx: PluginContext): Promise<void> {
    const remaining = this.#active != null ? Math.max(0, this.#active.endsAt - Date.now()) : 0;
    const jitter    = Math.floor(Math.random() * this.#cfg.jitterMs);
    const delay     = remaining > 0
      ? remaining + this.#cfg.cooldownMs + jitter
      : this.#cfg.cooldownMs + jitter;

    ctx.logger.debug('Próximo evento agendado.', { delayMs: delay });
    this.#cancelTimer();
    this.#timer = setTimeout(() => { background(this.#runEventCycle(ctx)); }, delay);
  }

  /** Loop principal: sorteia → executa → aguarda → encerra → reagenda. */
  async #runEventCycle(ctx: PluginContext): Promise<void> {
    try {
      await this.#startNewEvent(ctx);

      const waitMs = this.#active != null ? Math.max(0, this.#active.endsAt - Date.now()) : 0;
      this.#cancelTimer();
      // eslint-disable-next-line @typescript-eslint/no-misused-promises
      this.#timer = setTimeout(async () => {
        await this.#endEvent(ctx);
        await this.#scheduleNext(ctx);
      }, waitMs);
    } catch (err) {
      ctx.logger.error('Erro no ciclo de eventos.', { error: String(err) });
      // Sempre reagenda mesmo em erro - nunca deixa o loop quebrado
      await this.#scheduleNext(ctx);
    }
  }

  // Início e fim de evento

  /** Sorteia raridade e tipo, persiste e emite no event bus. */
  async #startNewEvent(ctx: PluginContext): Promise<void> {
    if (this.#sql == null) return;

    const roll  = Math.floor(Math.random() * 100) + 1; // 1–100
    const def   = this.#resolveEventDef(roll);
    const type  = RESOURCE_POOL[Math.floor(Math.random() * RESOURCE_POOL.length)]!;
    const index = EVENT_CATALOG.indexOf(def);
    const now   = Date.now();

    this.#active = Object.freeze({
      index,
      name:       def.name,
      type,
      multiplier: def.multiplier,
      startedAt:  now,
      endsAt:     now + def.durationMs,
    });

    await this.#persistStart(this.#active);
    await ctx.eventBus.emit<EventStartedEvent>({
      type: 'iris-event:started', timestamp: now, event: this.#active,
    });

    ctx.logger.info('Novo evento iniciado.', {
      name:       def.name,
      type,
      multiplier: def.multiplier,
      durationMs: def.durationMs,
    });

    await this.#announceToGroups(ctx, this.#active, def);
  }

  /** Encerra o evento ativo, persiste histórico, emite evento de fim. */
  async #endEvent(ctx: PluginContext): Promise<void> {
    if (this.#active == null) return;
    const ended = this.#active;
    this.#active = null;

    try {
      const row = await this.#sql?.general.queryOne<EventRow>(
        `SELECT * FROM iris_events WHERE id = 'global'`, [],
      );
      if (row != null) await this.#persistEnd(row);
    } catch (err) {
      ctx.logger.warn('Falha ao persistir fim de evento.', { error: String(err) });
    }

    await ctx.eventBus.emit<EventEndedEvent>({
      type: 'iris-event:ended', timestamp: Date.now(), event: ended,
    });
    ctx.logger.info('Evento encerrado.', { name: ended.name, type: ended.type });
  }

  // Anúncio em grupos

  /** Anuncia o evento apenas em grupos com `leveling = 1`. */
  async #announceToGroups(ctx: PluginContext, event: ActiveEvent, def: IrisEventDef): Promise<void> {
    if (this.#sql == null || this.#session == null) return;

    try {
      // findByFeature filtra automaticamente: leveling=1 AND ignore_group=0
      const rows = await this.#sql.groups.findByFeature('leveling');
      if (rows.length === 0) return;

      const stateRow = await this.#sql.general.queryOne<{ notified_groups: string }>(
        `SELECT notified_groups FROM iris_events WHERE id = 'global'`, [],
      );
      let notified: string[] = [];
      try {
        notified = stateRow != null ? (JSON.parse(stateRow.notified_groups) as string[]) : [];
      } catch { notified = []; }

      for (const group of rows) {
        if (notified.includes(group.id)) continue;
        try {
          const msg = this.#buildAnnouncement(event, def);
          // Verifica se o grupo habilitou anúncios de eventos
          const grpCfg = await this.#sql.general
            .queryOne<Record<string,unknown>>('SELECT * FROM group_settings WHERE chat_id=?', [group.id])
            .catch(() => null);
          if (!MessageGuard.requestAllowedSend(group.id, 'giveaway', grpCfg ?? null)) continue;
          await this.#session.sendText(group.id, msg);
          notified.push(group.id);
          await this.#sql.general.execute(
            `UPDATE iris_events SET notified_groups = ? WHERE id = 'global'`,
            [JSON.stringify(notified)],
          );
        } catch (err) {
          ctx.logger.warn('Falha ao anunciar evento no grupo.', {
            groupId: group.id, error: String(err),
          });
        }
      }
    } catch (err) {
      ctx.logger.warn('Falha ao listar grupos para anúncio de evento.', { error: String(err) });
    }
  }

  /** Monta o texto de anúncio do evento. */
  #buildAnnouncement(event: ActiveEvent, def: IrisEventDef): string {
    const durationM = Math.round(def.durationMs / 60_000);
    const endsAtStr = new Date(event.endsAt).toLocaleTimeString('pt-BR', {
      hour: '2-digit', minute: '2-digit',
    });
    const resourceLabel = (RESOURCE_LABEL as Partial<Record<string, string>>)[event.type] ?? event.type.toUpperCase();

    return [
      `${def.emoji} *${event.name}* ${def.emoji}`,
      ``,
      `╔════════════════════╗`,
      `║  ${def.color.padEnd(18)}  ║`,
      `╚════════════════════╝`,
      ``,
      `📢 Um novo evento começou!`,
      ``,
      `🎯 *Recurso:* ${resourceLabel}`,
      `⚡ *Multiplicador:* ${event.multiplier}×`,
      `⏱️ *Duração:* ${durationM} minutos`,
      `🕐 *Termina às:* ${endsAtStr}`,
      ``,
      `_Ganhe mais ${resourceLabel} durante este evento!_`,
    ].join('\n');
  }

  // Seleção de raridade

  /** Resolve a definição do evento baseada no roll (1–100). */
  #resolveEventDef(roll: number): IrisEventDef {
    for (const def of EVENT_CATALOG) {
      if (roll <= def.rarity) return def;
    }
    return EVENT_CATALOG[EVENT_CATALOG.length - 1]!;
  }

  // Persistência

  async #persistStart(event: ActiveEvent): Promise<void> {
    if (this.#sql == null) return;
    await this.#sql.general.execute(
      `INSERT INTO iris_events
         (id, active, event_index, event_name, event_type, multiplier, started_at, ends_at, notified_groups)
       VALUES ('global', 1, ?, ?, ?, ?, ?, ?, '[]')
       ON CONFLICT(id) DO UPDATE SET
         active = 1,
         event_index     = excluded.event_index,
         event_name      = excluded.event_name,
         event_type      = excluded.event_type,
         multiplier      = excluded.multiplier,
         started_at      = excluded.started_at,
         ends_at         = excluded.ends_at,
         notified_groups = '[]'`,
      [event.index, event.name, event.type, event.multiplier, event.startedAt, event.endsAt],
    );
  }

  async #persistEnd(row: EventRow): Promise<void> {
    if (this.#sql == null) return;
    await this.#sql.general.execute(
      `UPDATE iris_events SET
         active = 0,
         last_index   = ?,
         last_name    = ?,
         last_type    = ?,
         last_started = ?,
         notified_groups = '[]'
       WHERE id = 'global'`,
      [row.event_index, row.event_name, row.event_type, row.started_at],
    );
  }

  // Timer

  #cancelTimer(): void {
    if (this.#timer != null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }
}
