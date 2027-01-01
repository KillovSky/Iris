// Autopilot - recursos que a Íris dispara por iniciativa própria.
//
//   1. `autopilot.<feature>.masterEnable` no `config.json` (padrão `false`),
//      o interruptor global do dono do bot.
//   2. `groups.meta.autopilot.<feature>` (padrão ausente = `false`), ligado
//      por um admin do próprio grupo com `!autopilot ativar <feature>`.
//   3. `AutopilotFloodGuard`: todo envio passa por rate-limit por chat,
//      rate-limit global e jitter.
// `auto_lottery` também exige `groups.leveling = 1`. `autoTranslate` e
// `autoTranscribe` (que processam TODA mensagem recebida) exigem ainda o
// `acknowledgedApiRisk`, explicado em `AutopilotConfig` (`config/schema.ts`).

import { randomUUID }              from 'node:crypto';
import { BasePlugin }              from '../base-plugin.js';
import { MessageGuard }            from '../message-guard/index.js';
import { AutopilotFloodGuard }     from './flood-guard.js';
import type { PluginContext }      from '../../contracts/plugin.js';
import type { ISqlPlugin }         from '../sql/index.js';
import type { GroupMeta, GroupRecord } from '../sql/repositories.js';
import type { IScheduler, ScheduledActionFiredEvent } from '../scheduler/index.js';
import type { ISession }           from '../session/contracts.js';
import type { AutopilotConfig }    from '../../config/schema.js';
import { IrisConfigService }       from '../../config/service.js';
import { background } from '../../utils/background.js';

export type AutopilotFeature = 'autoTranslate' | 'autoTranscribe' | 'autoLottery' | 'alerts' | 'autoEvents';

export interface IAutopilot {
  /** Liga/desliga uma feature para um grupo específico (persistido em `meta.autopilot`). */
  setGroupOptIn(chatId: string, feature: AutopilotFeature, enabled: boolean): Promise<void>;
  /** Estado de opt-in de todas as features de um grupo + se o masterEnable global permite cada uma. */
  getStatus(chatId: string): Promise<Record<AutopilotFeature, { groupOptIn: boolean; masterEnabled: boolean; active: boolean }>>;
  /** Estatísticas do flood-guard, para diagnóstico (`!autopilot debug`, dono). */
  floodGuardStats(): ReturnType<AutopilotFloodGuard['stats']>;
}

const LOTTERY_KIND = 'autopilot-lottery-draw';
const RECURRING_MSG_KIND = 'autopilot-recurring-msg';
const EVENT_KIND = 'autopilot-event-suggestion';

export class AutopilotPlugin extends BasePlugin implements IAutopilot {
  override readonly meta = {
    id:           'iris/autopilot',
    version:      '2.2.0',
    description:  'Recursos automáticos opt-in: auto-loteria, alertas, sugestão de eventos/jogos (e opcionalmente auto-tradução/transcrição de alto risco).',
    dependencies: ['iris/sql', 'iris/scheduler', 'iris/session'] as string[],
  } as const;

  #sql:       ISqlPlugin | null = null;
  #scheduler: IScheduler | null = null;
  #session:   ISession   | null = null;
  #cfg:       AutopilotConfig  | null = null;
  #floodGuard: AutopilotFloodGuard | null = null;
  #unsub: (() => void) | null = null;
  #rescanTimer: ReturnType<typeof setInterval> | null = null;
  #recurringRescanTimer: ReturnType<typeof setInterval> | null = null;
  #eventsRescanTimer: ReturnType<typeof setInterval> | null = null;

  protected override async onInit(ctx: PluginContext): Promise<void> {
    // IrisConfigService não é um plugin registrado no Kernel - construímos
    // direto de ctx.rawConfig, mesmo padrão usado em SessionPlugin.
    const cfgService = IrisConfigService.fromProvider(ctx.rawConfig);
    this.#cfg        = cfgService.get('autopilot');
    this.#floodGuard = new AutopilotFloodGuard(this.#cfg.floodGuard);
    this.#sql        = ctx.services.get<ISqlPlugin>('iris/sql');
    this.#scheduler  = ctx.services.get<IScheduler>('iris/scheduler');
    this.#session    = ctx.services.get<ISession>('iris/session');

    ctx.services.register<IAutopilot>('iris/autopilot', this);
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    const sub = ctx.eventBus.on<ScheduledActionFiredEvent>('scheduler:fired', (event) => {
      this.#onScheduledFired(event, ctx).catch((err: unknown) => { ctx.logger.error('autopilot: falha ao processar evento agendado', { err }); });
    });
    this.#unsub = () => { sub.unsubscribe(); };

    // Garante que todo grupo com auto_lottery opt-in tenha um sorteio agendado.
    // Roda no boot e depois a cada 15 min - o comando `!autopilot ativar`
    // grava direto no `meta` do grupo (não tem acesso ao serviço deste
    // plugin), então este rescan periódico é quem efetivamente agenda o
    // primeiro sorteio de um grupo recém-optado, sem precisar reiniciar a Íris.
    if (this.#cfg?.autoLottery.masterEnable === true) {
      await this.#bootstrapLotterySchedules(ctx);
      this.#rescanTimer = setInterval(() => { background(this.#bootstrapLotterySchedules(ctx)); }, 15 * 60_000);
    }

    // Mesma lógica pra mensagens recorrentes - reaproveita o
    // opt-in `alerts` já existente em vez de criar mais um interruptor.
    if (this.#cfg?.alerts.masterEnable === true) {
      await this.#bootstrapRecurringMessages(ctx);
      this.#recurringRescanTimer = setInterval(() => { background(this.#bootstrapRecurringMessages(ctx)); }, 15 * 60_000);
    }

    // Mesma lógica pra sugestões de evento/jogo - feature 100% local (sem
    // chamada de API), então não tem o risco de flood de API do tradutor.
    if (this.#cfg?.autoEvents.masterEnable === true) {
      await this.#bootstrapEventSchedules(ctx);
      this.#eventsRescanTimer = setInterval(() => { background(this.#bootstrapEventSchedules(ctx)); }, 15 * 60_000);
    }
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    this.#unsub?.();
    this.#unsub = null;
    if (this.#rescanTimer !== null) { clearInterval(this.#rescanTimer); this.#rescanTimer = null; }
    if (this.#recurringRescanTimer !== null) { clearInterval(this.#recurringRescanTimer); this.#recurringRescanTimer = null; }
    if (this.#eventsRescanTimer !== null) { clearInterval(this.#eventsRescanTimer); this.#eventsRescanTimer = null; }
  }

  protected override async onDispose(): Promise<void> {
    this.#floodGuard?.reset();
    this.#sql = null; this.#scheduler = null; this.#session = null; this.#cfg = null; this.#floodGuard = null;
  }

  // IAutopilot

  async setGroupOptIn(chatId: string, feature: AutopilotFeature, enabled: boolean): Promise<void> {
    const sql = this.#requireSql();
    await sql.groups.upsert(chatId);
    await sql.groups.setMeta(chatId, 'default', { autopilot: { [feature]: enabled } });

    // Ativou auto-loteria agora? Agenda o primeiro sorteio na hora, sem
    // esperar o próximo boot - mas com o mesmo jitter/checagens de sempre.
    if (feature === 'autoLottery' && enabled && this.#cfg?.autoLottery.masterEnable === true) {
      const group = await sql.groups.findById(chatId);
      if ((group?.leveling ?? 0) === 1) await this.#scheduleNextDraw(chatId);
    }

    if (feature === 'alerts' && enabled && this.#cfg?.alerts.masterEnable === true) {
      const meta = await sql.groups.getMeta(chatId);
      for (const msg of meta.recurringMessages ?? []) await this.#scheduleRecurringMessage(chatId, msg.id, msg.intervalMs);
    }

    // Ativou auto_events agora? Agenda a primeira sugestão na hora.
    if (feature === 'autoEvents' && enabled && this.#cfg?.autoEvents.masterEnable === true) {
      await this.#scheduleNextEvent(chatId);
    }
  }

  async getStatus(chatId: string): ReturnType<IAutopilot['getStatus']> {
    const sql  = this.#requireSql();
    const cfg  = this.#requireCfg();
    const meta = await sql.groups.getMeta(chatId);
    const opt  = meta.autopilot ?? {};

    // `autoTranslate`/`autoTranscribe` só ficam `active` com os QUATRO gates
    // simultâneos (master + risco reconhecido + opt-in do grupo - o quarto,
    // FloodGuard, é aplicado no envio, não é um booleano de status). Reportar
    // isso corretamente aqui é o que permite ao `!autopilot status` explicar
    // pro admin por que a feature não liga mesmo com tudo aparentemente ok.
    const translateActive  = cfg.autoTranslate.masterEnable  && cfg.autoTranslate.acknowledgedApiRisk  && (opt.autoTranslate  ?? false);
    const transcribeActive = cfg.autoTranscribe.masterEnable && cfg.autoTranscribe.acknowledgedApiRisk && (opt.autoTranscribe ?? false);

    return {
      autoTranslate:  { groupOptIn: opt.autoTranslate  ?? false, masterEnabled: cfg.autoTranslate.masterEnable,  active: translateActive },
      autoTranscribe: { groupOptIn: opt.autoTranscribe ?? false, masterEnabled: cfg.autoTranscribe.masterEnable, active: transcribeActive },
      autoLottery:    { groupOptIn: opt.autoLottery    ?? false, masterEnabled: cfg.autoLottery.masterEnable,    active: cfg.autoLottery.masterEnable    && (opt.autoLottery    ?? false) },
      alerts:         { groupOptIn: opt.alerts         ?? false, masterEnabled: cfg.alerts.masterEnable,        active: cfg.alerts.masterEnable         && (opt.alerts         ?? false) },
      autoEvents:     { groupOptIn: opt.autoEvents     ?? false, masterEnabled: cfg.autoEvents.masterEnable,    active: cfg.autoEvents.masterEnable     && (opt.autoEvents     ?? false) },
    };
  }

  floodGuardStats(): ReturnType<AutopilotFloodGuard['stats']> {
    return this.#requireFloodGuard().stats();
  }

  // Auto-loteria

  /** Agenda o próximo sorteio de um grupo, com jitter pra não sincronizar grupos. */
  async #scheduleNextDraw(chatId: string): Promise<void> {
    const cfg       = this.#requireCfg().autoLottery;
    const scheduler = this.#requireScheduler();
    const jitter    = cfg.intervalMs * cfg.intervalJitter * (Math.random() * 2 - 1);
    const executeAt = Date.now() + Math.max(60_000, cfg.intervalMs + jitter);

    await scheduler.schedule({
      type:      'custom',
      targetId:  chatId,
      chatId,
      payload:   { kind: LOTTERY_KIND },
      executeAt,
    });
  }

  async #bootstrapLotterySchedules(ctx: PluginContext): Promise<void> {
    const sql       = this.#requireSql();
    const scheduler = this.#requireScheduler();
    const groups    = await sql.groups.findByFeature('leveling');

    for (const group of groups) {
      try {
        const meta = await sql.groups.getMeta(group.id);
        if (meta.autopilot?.autoLottery !== true) continue;

        const pending = await scheduler.pending(group.id);
        const hasDraw = pending.some((a) => a.type === 'custom' && (a.payload as { kind?: string }).kind === LOTTERY_KIND);
        if (!hasDraw) await this.#scheduleNextDraw(group.id);
      } catch (err) {
        ctx.logger.warn(`autopilot: falha ao agendar loteria para ${group.id}`, { err: String(err) });
      }
    }
  }

  async #onScheduledFired(event: ScheduledActionFiredEvent, ctx: PluginContext): Promise<void> {
    const { action } = event;
    const kind = (action.payload as { kind?: string }).kind;

    if (action.type === 'custom' && kind === LOTTERY_KIND) {
      await this.#onLotteryFired(event, ctx);
      return;
    }
    if (action.type === 'custom' && kind === RECURRING_MSG_KIND) {
      await this.#onRecurringMessageFired(event, ctx);
      return;
    }
    if (action.type === 'custom' && kind === EVENT_KIND) {
      await this.#onEventFired(event, ctx);
      return;
    }
  }

  async #onLotteryFired(event: ScheduledActionFiredEvent, ctx: PluginContext): Promise<void> {
    const { action } = event;

    const chatId = action.chatId;
    const cfg    = this.#requireCfg().autoLottery;
    const sql    = this.#requireSql();

    try {
      const [group, meta] = await Promise.all([sql.groups.findById(chatId), sql.groups.getMeta(chatId)]);

      // Reconfirma as 3 condições no momento do disparo - configs podem ter
      // mudado desde que o sorteio foi agendado (grupo desativou leveling,
      // admin desativou o opt-in, ou o dono desligou o masterEnable).
      const stillEligible =
        this.#requireCfg().autoLottery.masterEnable &&
        (group?.leveling ?? 0) === 1 &&
        meta.autopilot?.autoLottery === true;

      if (stillEligible) await this.#runDraw(chatId, group!, cfg, ctx);
    } finally {
      // Sempre reagenda (se ainda elegível) pra manter o ciclo - checagem
      // de elegibilidade repetida dentro do próprio #scheduleNextDraw's
      // caller garante que grupos desativados simplesmente parem de repovoar.
      const meta = await sql.groups.getMeta(chatId);
      if (meta.autopilot?.autoLottery === true) await this.#scheduleNextDraw(chatId);
    }
  }

  async #runDraw(chatId: string, group: GroupRecord, cfg: AutopilotConfig['autoLottery'], ctx: PluginContext): Promise<void> {
    const groupMeta = await this.#requireSql().groups.getMeta(chatId);
    const guardOk = MessageGuard.requestAllowedSend(
      chatId, 'auto_lottery',
      { ...group, ...MessageGuard.flattenAutopilotMeta(groupMeta.autopilot), quietHours: groupMeta.quietHours },
    );
    if (!guardOk) return;

    const decision = this.#requireFloodGuard().tryReserve(chatId);
    if (!decision.allowed) {
      ctx.logger.debug(`autopilot: loteria de ${chatId} suprimida (${decision.reason ?? 'sem motivo'})`);
      return;
    }

    const prize = Math.floor(cfg.minPrize + Math.random() * (cfg.maxPrize - cfg.minPrize));
    const drawId = randomUUID().slice(0, 8);

    await new Promise((r) => setTimeout(r, decision.delayMs));

    MessageGuard.enterCommand(chatId);
    try {
      await this.#requireSession().sendText(
        chatId,
        ctx.i18n.t('autopilot.lottery.opened', { prize: String(prize), minutes: String(Math.round(cfg.entryWindowMs / 60_000)) }),
      );
    } finally {
      MessageGuard.exitCommand(chatId);
    }

    // Fecha a rodada depois da janela de entrada via o próprio Scheduler —
    // reaproveita o mecanismo já existente de 'giveaway-end', mas com um
    // payload próprio pra não colidir com o sistema de giveaway manual.
    await this.#requireScheduler().schedule({
      type:      'custom',
      targetId:  chatId,
      chatId,
      payload:   { kind: 'autopilot-lottery-close', drawId },
      executeAt: Date.now() + cfg.entryWindowMs,
    });
  }

  // Mensagens recorrentes, sob o mesmo opt-in `alerts` do grupo.

  async #scheduleRecurringMessage(chatId: string, msgId: string, intervalMs: number): Promise<void> {
    await this.#requireScheduler().schedule({
      type:      'custom',
      targetId:  chatId,
      chatId,
      payload:   { kind: RECURRING_MSG_KIND, msgId },
      executeAt: Date.now() + Math.max(60_000, intervalMs),
    });
  }

  async #bootstrapRecurringMessages(ctx: PluginContext): Promise<void> {
    const sql       = this.#requireSql();
    const scheduler = this.#requireScheduler();

    const groups = await sql.groups.findAll();
    for (const group of groups) {
      try {
        const meta = await sql.groups.getMeta(group.id);
        if (meta.autopilot?.alerts !== true) continue;

        const pending = await scheduler.pending(group.id);
        for (const msg of meta.recurringMessages ?? []) {
          const already = pending.some((a) =>
            a.type === 'custom' && (a.payload as { kind?: string; msgId?: string }).kind === RECURRING_MSG_KIND
            && (a.payload as { msgId?: string }).msgId === msg.id);
          if (!already) await this.#scheduleRecurringMessage(group.id, msg.id, msg.intervalMs);
        }
      } catch (err) {
        ctx.logger.warn(`autopilot: falha ao agendar mensagens recorrentes de ${group.id}`, { err: String(err) });
      }
    }
  }

  async #onRecurringMessageFired(event: ScheduledActionFiredEvent, ctx: PluginContext): Promise<void> {
    const { action } = event;
    const chatId = action.chatId;
    const msgId  = (action.payload as { msgId?: string }).msgId;
    if (msgId == null) return;

    try {
      const sql = this.#requireSql();
      const [group, meta] = await Promise.all([sql.groups.findById(chatId), sql.groups.getMeta(chatId)]);
      const msg = meta.recurringMessages?.find((m) => m.id === msgId);

      const stillEligible = this.#requireCfg().alerts.masterEnable && meta.autopilot?.alerts === true && msg != null;
      if (stillEligible && group != null) {
        const guardOk = MessageGuard.requestAllowedSend(
          chatId, 'alert',
          { ...group, ...MessageGuard.flattenAutopilotMeta(meta.autopilot), quietHours: meta.quietHours },
        );
        if (guardOk) {
          const decision = this.#requireFloodGuard().tryReserve(chatId);
          if (decision.allowed) {
            await new Promise((r) => setTimeout(r, decision.delayMs));
            MessageGuard.enterCommand(chatId);
            try {
              await this.#requireSession().sendText(chatId, msg.text);
            } finally {
              MessageGuard.exitCommand(chatId);
            }
          } else {
            ctx.logger.debug(`autopilot: mensagem recorrente de ${chatId} suprimida (${decision.reason ?? 'sem motivo'})`);
          }
        }
      }
    } finally {
      // Só reagenda se a mensagem ainda existir na lista (não foi removida via !agendarmsg remover).
      const meta = await this.#requireSql().groups.getMeta(chatId);
      const msg  = meta.recurringMessages?.find((m) => m.id === msgId);
      if (msg != null && meta.autopilot?.alerts === true) await this.#scheduleRecurringMessage(chatId, msg.id, msg.intervalMs);
    }
  }

  // Sugere periodicamente uma atividade nos grupos que ativaram.

  async #scheduleNextEvent(chatId: string): Promise<void> {
    const cfg       = this.#requireCfg().autoEvents;
    const scheduler = this.#requireScheduler();
    const jitter    = cfg.intervalMs * cfg.intervalJitter * (Math.random() * 2 - 1);
    const executeAt = Date.now() + Math.max(60_000, cfg.intervalMs + jitter);

    await scheduler.schedule({
      type:      'custom',
      targetId:  chatId,
      chatId,
      payload:   { kind: EVENT_KIND },
      executeAt,
    });
  }

  async #bootstrapEventSchedules(ctx: PluginContext): Promise<void> {
    const sql       = this.#requireSql();
    const scheduler = this.#requireScheduler();
    const groups    = await sql.groups.findAll();

    for (const group of groups) {
      try {
        const meta = await sql.groups.getMeta(group.id);
        if (meta.autopilot?.autoEvents !== true) continue;

        const pending  = await scheduler.pending(group.id);
        const hasEvent = pending.some((a) => a.type === 'custom' && (a.payload as { kind?: string }).kind === EVENT_KIND);
        if (!hasEvent) await this.#scheduleNextEvent(group.id);
      } catch (err) {
        ctx.logger.warn(`autopilot: falha ao agendar evento para ${group.id}`, { err: String(err) });
      }
    }
  }

  async #onEventFired(event: ScheduledActionFiredEvent, ctx: PluginContext): Promise<void> {
    const { action } = event;
    const chatId = action.chatId;

    try {
      const sql = this.#requireSql();
      const [group, meta] = await Promise.all([sql.groups.findById(chatId), sql.groups.getMeta(chatId)]);

      const stillEligible =
        this.#requireCfg().autoEvents.masterEnable &&
        meta.autopilot?.autoEvents === true &&
        group != null;

      if (stillEligible) await this.#suggestEvent(chatId, group, meta.autopilot, meta.autopilot?.eventHistory ?? [], ctx);
    } finally {
      const meta = await this.#requireSql().groups.getMeta(chatId);
      if (meta.autopilot?.autoEvents === true) await this.#scheduleNextEvent(chatId);
    }
  }

  async #suggestEvent(
    chatId:  string,
    group:   GroupRecord,
    autopilotMeta: NonNullable<GroupMeta['autopilot']> | undefined,
    history: string[],
    ctx:     PluginContext,
  ): Promise<void> {
    const groupMeta = await this.#requireSql().groups.getMeta(chatId);
    const guardOk = MessageGuard.requestAllowedSend(
      chatId, 'auto_events',
      { ...group, ...MessageGuard.flattenAutopilotMeta(autopilotMeta), quietHours: groupMeta.quietHours },
    );
    if (!guardOk) return;

    const decision = this.#requireFloodGuard().tryReserve(chatId);
    if (!decision.allowed) {
      ctx.logger.debug(`autopilot: sugestão de evento em ${chatId} suprimida (${decision.reason ?? 'sem motivo'})`);
      return;
    }

    const noRepeatLast = this.#requireCfg().autoEvents.noRepeatLast;
    const pick = pickEvent(history, noRepeatLast);
    if (pick == null) return; // catálogo esgotado pelo filtro de repetição (não deveria acontecer, mas defensivo)

    await new Promise((r) => setTimeout(r, decision.delayMs));

    MessageGuard.enterCommand(chatId);
    try {
      await this.#requireSession().sendText(chatId, ctx.i18n.t(pick.textKey, { usage: pick.usage }));
    } finally {
      MessageGuard.exitCommand(chatId);
    }

    const newHistory = [...history, pick.id].slice(-noRepeatLast);
    await this.#requireSql().groups.setMeta(chatId, 'default', { autopilot: { eventHistory: newHistory } });
  }

  // Helpers de acesso seguro

  #requireSql():         ISqlPlugin           { if (this.#sql == null) throw new Error('iris/autopilot: sql não inicializado'); return this.#sql; }
  #requireScheduler():   IScheduler           { if (this.#scheduler == null) throw new Error('iris/autopilot: scheduler não inicializado'); return this.#scheduler; }
  #requireSession():     ISession             { if (this.#session == null) throw new Error('iris/autopilot: session não disponível'); return this.#session; }
  #requireCfg():         AutopilotConfig      { if (this.#cfg == null) throw new Error('iris/autopilot: config não carregada'); return this.#cfg; }
  #requireFloodGuard():  AutopilotFloodGuard  { if (this.#floodGuard == null) throw new Error('iris/autopilot: flood-guard não inicializado'); return this.#floodGuard; }
}

// Decidem se a auto-tradução ou auto-transcrição devem disparar. Não enviam nada.

export interface AutoTranslateInput {
  readonly chatId:          string;
  readonly text:            string;
  readonly detectedLang:    string | null;
  readonly detectedConfidence: number;
  readonly groupMeta:       GroupMeta | null;
}

/** TODO: chamar a partir de `messaging/dispatcher.ts`, antes das demais automações de texto. */
export function shouldAutoTranslate(input: AutoTranslateInput, cfg: AutopilotConfig['autoTranslate']): boolean {
  if (!cfg.masterEnable) return false;
  if (!cfg.acknowledgedApiRisk) return false;
  if (input.groupMeta?.autopilot?.autoTranslate !== true) return false;
  if (input.text.length === 0 || input.text.length > cfg.maxChars) return false;
  if (input.detectedLang == null || input.detectedLang === cfg.homeLanguage) return false;
  return input.detectedConfidence >= cfg.minConfidence;
}

export interface AutoTranscribeInput {
  readonly chatId:         string;
  readonly durationSec:    number;
  readonly groupMeta:      GroupMeta | null;
}

/** TODO(integração): não existe ainda um motor de voz→texto no projeto (`!tts` só faz texto→voz). */
export function shouldAutoTranscribe(input: AutoTranscribeInput, cfg: AutopilotConfig['autoTranscribe']): boolean {
  if (!cfg.masterEnable) return false;
  if (!cfg.acknowledgedApiRisk) return false;
  if (input.groupMeta?.autopilot?.autoTranscribe !== true) return false;
  return input.durationSec > 0 && input.durationSec <= cfg.maxDurationSec;
}

// Catálogo de atividades sugeridas pelo autoEvents.

interface EventCatalogEntry {
  readonly id:      string;
  readonly textKey: string;
  readonly usage:   string;
}

const EVENT_CATALOG: readonly EventCatalogEntry[] = [
  { id: 'forca',         textKey: 'autopilot.events.suggest.forca',         usage: '!forca' },
  { id: 'quiz',          textKey: 'autopilot.events.suggest.quiz',          usage: '!quiz' },
  { id: 'mix',           textKey: 'autopilot.events.suggest.mix',           usage: '!mix start' },
  { id: 'poll',          textKey: 'autopilot.events.suggest.poll',          usage: '!poll create' },
  { id: 'roletadesafio', textKey: 'autopilot.events.suggest.roletadesafio', usage: '!roletadesafio' },
  { id: 'giveaway',      textKey: 'autopilot.events.suggest.giveaway',      usage: '!giveaway start' },
];

/**
 * Escolhe uma entrada do catálogo que não esteja nas últimas `noRepeatLast` sugestões (`history`, mais
 * recente por último).
 */
export function pickEvent(history: readonly string[], noRepeatLast: number): EventCatalogEntry | null {
  const recentIds = new Set(history.slice(-noRepeatLast));
  const eligible  = EVENT_CATALOG.filter((e) => !recentIds.has(e.id));
  if (eligible.length === 0) return null;
  const chosen = eligible[Math.floor(Math.random() * eligible.length)];
  return chosen ?? null;
}
