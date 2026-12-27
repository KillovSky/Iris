// Plugin de leveling com motor CEP - XP por mensagem, level-up com materiais.

import { BasePlugin }          from '../base-plugin.js';
import { parseConfig }         from '../../utils/config.js';
import { SYSTEM_STREAMS }      from '../../cep/engine/cep-engine.js';
import type { PluginContext }   from '../../contracts/plugin.js';
import type { BaseEvent, EventSubscription } from '../../contracts/event-bus.js';
import type { MessageReceivedEvent }         from '../session/contracts.js';
import type { ISqlPlugin }     from '../sql/index.js';
import type { IPermissions }   from '../permissions/index.js';
import type { LevelingMaterials } from '../sql/repositories.js';
import type { IEventsPlugin }  from '../events/index.js';
import type { ICepPlugin }     from '../cep/index.js';
import type { Subscription, IEventStream } from '../../cep/contracts.js';
import { MessageGuard } from '../message-guard/index.js';
import type { ISession }       from '../session/contracts.js';
import { background } from '../../utils/background.js';

export interface LevelUpEvent extends BaseEvent {
  readonly type:      'leveling:level-up';
  readonly userId:    string;
  readonly chatId:    string;
  readonly oldLevel:  number;
  readonly newLevel:  number;
  readonly totalXp:   number;
  readonly materials: Readonly<LevelingMaterials>;
}

export interface XpGrantedEvent extends BaseEvent {
  readonly type:   'leveling:xp-granted';
  readonly userId: string;
  readonly chatId: string;
  readonly xp:     number;
  readonly total:  number;
}

export function xpRequired(level: number, base: number, multiplier: number): number {
  return Math.floor((level + 1) * base * multiplier);
}

export function xpForLevel(level: number, xpPerLevel: number): number {
  return Math.max(1, Math.floor(Math.max(1, level) * xpPerLevel));
}

export function levelForXpFull(totalXp: number, base: number, multiplier: number): number {
  let level = 1;
  let accumulated = 0;
  for (;;) {
    const req = xpRequired(level, base, multiplier);
    if (accumulated + req > totalXp) break;
    accumulated += req;
    level++;
  }
  return Math.max(1, level - 1);
}

export function levelForXp(totalXp: number, xpPerLevel: number): number {
  if (totalXp <= 0) return 0;
  let level = 0;
  let accumulated = 0;
  for (;;) {
    const nextLevel = level + 1;
    const req = xpForLevel(nextLevel, xpPerLevel);
    if (accumulated + req > totalXp) break;
    accumulated += req;
    level = nextLevel;
  }
  return level;
}

export function calculateLevelUp(
  currentLevel:     number,
  currentXp:        number,
  base:             number,
  multiplier:       number,
  materialWins:     Readonly<Record<string, number>>,
  materialMultiply: number,
): {
  levelsGained: number;
  newLevel:     number;
  nextLevelXp:  number;
  materials:    LevelingMaterials;
} {
  const baseProd = base * multiplier;
  let reqXp      = xpRequired(currentLevel, base, multiplier);

  if (currentXp < reqXp) {
    return { levelsGained: 0, newLevel: currentLevel, nextLevelXp: reqXp, materials: {} };
  }

  let levelsGained = Math.floor(((currentXp - reqXp) / baseProd) ** 0.82);
  let fullLevel    = currentLevel + levelsGained;
  reqXp = xpRequired(fullLevel, base, multiplier);

  if (currentXp >= reqXp) {
    levelsGained += 1;
    fullLevel     = currentLevel + levelsGained;
    reqXp         = xpRequired(fullLevel, base, multiplier);
  }

  levelsGained   = Math.max(0, levelsGained);
  const newLevel = currentLevel + levelsGained;
  const baseLevel = newLevel - 1;
  const materials: LevelingMaterials = {};

  for (const [mat, win] of Object.entries(materialWins)) {
    let raw = Math.floor(win * (baseLevel * materialMultiply) - baseLevel);
    if (raw <= 0 || !isFinite(raw)) raw = win;
    (materials as Record<string, number>)[mat] = raw;
  }

  return { levelsGained, newLevel, nextLevelXp: reqXp, materials };
}

class XpCooldownStore {
  readonly #store       = new Map<string, number>();
  readonly #cooldownMs: number;

  constructor(cooldownMs: number) { this.#cooldownMs = cooldownMs; }

  canGain(userId: string): boolean {
    const exp = this.#store.get(userId);
    if (exp === undefined) return true;
    if (Date.now() >= exp) { this.#store.delete(userId); return true; }
    return false;
  }

  record(userId: string): void {
    this.#store.set(userId, Date.now() + this.#cooldownMs);
  }

  clear(): void { this.#store.clear(); }
}

interface XpGrant {
  readonly userId:  string;
  readonly chatId:  string;
  readonly xp:      number;
  readonly isGroup: boolean;
}

interface LevelingConfig extends Record<string, unknown> {
  xpMin?:            number;
  xpMax?:            number;
  xpBase?:           number;
  xpMultiplier?:     number;
  xpCooldownMs?:     number;
  trackPerGroup?:    boolean;
  announceLevelUp?:  boolean;
  materialWins?:     Record<string, number>;
  materialMultiply?: number;
  /** Tamanho do lote para flush bulk. */
  batchSize?:        number;
  /** Intervalo máximo de flush em ms. */
  batchFlushMs?:     number;
}

const DEFAULT_MATERIAL_WINS: Record<string, number> = {
  coins: 10, diamond: 1, rubi: 1,
  gold: 2, iron: 3, stone: 5, wood: 8,
};

export class LevelingPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/leveling',
    version:      '2.0.0',
    description:  'Sistema de XP e níveis com batching CEP e bulk writes',
    dependencies: ['iris/cep', 'iris/sql', 'iris/permissions'] as string[],
  } as const;

  readonly #subs:    EventSubscription[] = [];
  readonly #cepSubs: Subscription[]      = [];

  #cooldown: XpCooldownStore | null = null;
  #cfg = {
    xpMin:            1,    xpMax:            5,
    xpBase:           50,   xpMultiplier:     1.2,
    xpCooldownMs:     5_000, trackPerGroup:   true,
    announceLevelUp:  true,
    materialWins:     DEFAULT_MATERIAL_WINS,
    materialMultiply: 0.3,
    batchSize:        5,
    batchFlushMs:     500,
  };

  #sql:    ISqlPlugin    | null = null;
  #perms:  IPermissions  | null = null;
  #events: IEventsPlugin | null = null;
  #cep:    ICepPlugin    | null = null;
  #session: ISession     | null = null;

  // Ciclo de vida

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const { config: raw } = parseConfig<LevelingConfig>(ctx.config, {
      xpMin: 1, xpMax: 5, xpBase: 50, xpMultiplier: 1.2,
      xpCooldownMs: 5_000, trackPerGroup: true, announceLevelUp: true,
      materialWins: DEFAULT_MATERIAL_WINS, materialMultiply: 0.3,
      batchSize: 5, batchFlushMs: 500,
    });

    this.#cfg = {
      xpMin:            raw.xpMin            ?? 1,
      xpMax:            raw.xpMax            ?? 5,
      xpBase:           raw.xpBase           ?? 50,
      xpMultiplier:     raw.xpMultiplier     ?? 1.2,
      xpCooldownMs:     raw.xpCooldownMs     ?? 5_000,
      trackPerGroup:    raw.trackPerGroup    ?? true,
      announceLevelUp:  raw.announceLevelUp  ?? true,
      materialWins:     (raw.materialWins) ?? DEFAULT_MATERIAL_WINS,
      materialMultiply: raw.materialMultiply ?? 0.3,
      batchSize:        raw.batchSize        ?? 5,
      batchFlushMs:     raw.batchFlushMs     ?? 500,
    };

    this.#cooldown = new XpCooldownStore(this.#cfg.xpCooldownMs);
    this.#cep      = ctx.services.get<ICepPlugin>('iris/cep');
    this.#sql      = ctx.services.get<ISqlPlugin>('iris/sql');
    this.#perms    = ctx.services.get<IPermissions>('iris/permissions');
    this.#events   = ctx.services.getOrNull<IEventsPlugin>('iris/events');
    this.#session  = ctx.services.getOrNull<ISession>('iris/session');

    ctx.logger.info('Leveling CEP inicializado.', {
      xpMin: this.#cfg.xpMin, xpMax: this.#cfg.xpMax,
      batchSize: this.#cfg.batchSize, batchFlushMs: this.#cfg.batchFlushMs,
    });
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    const engine = this.#cep!.engine;

    // Stream de concessões de XP para janela de batching
    let xpStream: ReturnType<typeof engine.getStream<XpGrant>>;
    try {
      xpStream = engine.getStream<XpGrant>(SYSTEM_STREAMS.LEVELING);
    } catch {
      xpStream = engine.createStream<XpGrant>(SYSTEM_STREAMS.LEVELING);
    }

    // CountWindow: acumula XP grants e faz flush em lotes
    // sizeMs via slideMs: garante flush mesmo com menos de batchSize eventos
    const batchWindow = engine.window<XpGrant>(SYSTEM_STREAMS.LEVELING, {
      strategy:  'count',
      sizeCount: this.#cfg.batchSize,
      slideMs:   this.#cfg.batchFlushMs,
    });

    const sub = batchWindow.onWindow(
      (result) => { background(this.#processBatch(result.events, ctx)); },
    );
    this.#cepSubs.push(sub);

    // Inscreve no stream de mensagens e enfileira XP grants
    const msgSub = engine.getStream<MessageReceivedEvent>(SYSTEM_STREAMS.MESSAGES).subscribe(
      (event) => { background(this.#enqueue(event, xpStream, ctx)); },
    );
    this.#cepSubs.push(msgSub);

    ctx.logger.info('Leveling CEP ativo — batching habilitado.', {
      batchSize: this.#cfg.batchSize,
    });
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    for (const s of this.#subs)    s.unsubscribe();
    for (const s of this.#cepSubs) s.cancel();
    this.#subs.length    = 0;
    this.#cepSubs.length = 0;
  }

  protected override async onDispose(): Promise<void> {
    this.#cooldown?.clear();
    this.#cooldown = null;
    this.#sql = this.#perms = this.#cep = this.#session = null;
  }

  // Enfileiramento de XP

  async #enqueue(
    event:     MessageReceivedEvent,
    xpStream:  IEventStream<XpGrant>,
    _ctx:      PluginContext,
  ): Promise<void> {
    if (this.#sql == null || this.#cooldown == null) return;

    const { message } = event;
    const userId  = message.sender.id;
    const chatId  = message.chat.id;
    const isGroup = message.chat.isGroup;

    if (isGroup) {
      const groupRow = await this.#sql.groups.findById(chatId).catch(() => null);
      if ((groupRow?.ignore_group ?? 0) === 1) return;
      if ((groupRow?.leveling ?? 0) === 0) return;
    }

    if (this.#perms != null && !(await this.#perms.hasLevel(userId, 'user').catch(() => false))) return;
    if (!this.#cooldown.canGain(userId)) return;
    this.#cooldown.record(userId);

    const baseXp = Math.floor(
      Math.random() * (this.#cfg.xpMax - this.#cfg.xpMin + 1) + this.#cfg.xpMin,
    );
    const xp = this.#events != null ? this.#events.applyMultiplier('xp', baseXp) : baseXp;

    await xpStream.emit({ userId, chatId, xp, isGroup });
  }

  // Flush de lote (bulk write)

  /** Processa um lote de concessões de XP com um único ciclo de DB. */
  async #processBatch(
    grants: readonly XpGrant[],
    ctx:    PluginContext,
  ): Promise<void> {
    if (this.#sql == null || grants.length === 0) return;

    // Agrupa por userId - soma XP de múltiplas mensagens no mesmo flush
    const byUser = new Map<string, { xp: number; chatIds: Set<string>; isGroup: boolean }>();
    for (const g of grants) {
      const entry = byUser.get(g.userId) ?? { xp: 0, chatIds: new Set(), isGroup: g.isGroup };
      entry.xp += g.xp;
      if (g.isGroup) entry.chatIds.add(g.chatId);
      byUser.set(g.userId, entry);
    }

    // Processa cada usuário único no lote
    for (const [userId, { xp, chatIds, isGroup }] of byUser) {
      try {
        await this.#sql.users.upsert(userId);
        await this.#sql.users.addXp(userId, 'default', xp);

        const updated = await this.#sql.users.findById(userId);
        if (updated == null) continue;

        // Usa o level atual do DB (pode ter sido avançado por !cheat), não assume oldLevel
        const chatId   = [...chatIds][0] ?? '';
        const dbLevel  = updated.level;

        await ctx.eventBus.emit<XpGrantedEvent>({
          type: 'leveling:xp-granted', timestamp: Date.now(),
          userId, chatId, xp, total: updated.xp,
        });

        const { levelsGained, newLevel, materials } = calculateLevelUp(
          dbLevel, updated.xp,
          this.#cfg.xpBase, this.#cfg.xpMultiplier,
          this.#cfg.materialWins, this.#cfg.materialMultiply,
        );

        // Alias para manter compatibilidade do bloco de level-up abaixo
        const oldLevel = dbLevel;

        if (levelsGained > 0) {
          await this.#sql.users.levelUp(userId, 'default', newLevel, materials);
          this.#perms?.invalidate(userId);

          ctx.logger.info('Level-up!', { userId, oldLevel, newLevel, levelsGained });

          await ctx.eventBus.emit<LevelUpEvent>({
            type: 'leveling:level-up', timestamp: Date.now(),
            userId, chatId, oldLevel, newLevel, totalXp: updated.xp,
            materials: Object.freeze({ ...materials }),
          });

          // Anúncio no chat se configurado e sessão disponível
          if (this.#cfg.announceLevelUp && this.#session != null && chatId !== "") {
            // Verifica se o grupo habilitou anúncios de level-up
            const grpRow = await this.#sql.general
              .queryOne<Record<string, unknown>>(
                'SELECT announce_level_up FROM group_settings WHERE chat_id=?',
                [chatId],
              ).catch(() => null);
            if (!MessageGuard.requestAllowedSend(chatId, 'level_up', grpRow ?? null)) {
              ctx.logger.debug('Leveling: anúncio bloqueado (guard)', { chatId });
            } else
            try {
              const matLines = Object.entries(materials)
                .filter(([, v]) => (v ?? 0) > 0)
                .map(([k, v]) => {
                  const icons: Record<string, string> = {
                    coins: '💰', diamond: '💎', rubi: '🔴',
                    gold: '🏆', iron: '🪙', stone: '🪨', wood: '🌲',
                  };
                  return `${icons[k] ?? '•'} ${k}: +${v}`;
                }).join('\n');

              const xpBase  = this.#cfg.xpBase;
              const xpMult  = this.#cfg.xpMultiplier;
              const reqXp   = Math.floor((newLevel + 1) * xpBase * xpMult);
              const rankIdx = Math.min(Math.floor(newLevel / 5), 9);
              const ranks   = ['🪨','🪵','🪙','🏆','🔴','💎','🔵','🌟','👑','⚡'];
              const patente = `${ranks[rankIdx] ?? '⚡'} Rank ${newLevel}`;

              const rewards = matLines !== '' ? matLines : '—';
              const text    = ctx.i18n.t('leveling.level_up', {
                name:     `@${userId.replace(/@.*/, '')}`,
                level:    String(newLevel),
                patente,
                xp:       String(updated.xp),
                required: String(reqXp),
                rewards,
              });

              await this.#session.sendText(chatId, text, {
                mentions: [userId],
              });
            } catch (e) {
              ctx.logger.warn('Leveling: falha ao anunciar level-up', { e: String(e) });
            }
          }
        }

        // Registro por grupo (um UPDATE por grupo distinto na janela)
        if (this.#cfg.trackPerGroup && isGroup) {
          for (const gChatId of chatIds) {
            await this.#sql.leveling.upsert(userId, gChatId);
            await this.#sql.leveling.addXp(userId, gChatId, 'default', xp);
            if (levelsGained > 0) {
              await this.#sql.leveling.levelUp(userId, gChatId, 'default', newLevel, materials);
            }
          }
        }
      } catch (err) {
        ctx.logger.error('Leveling: erro ao processar lote.', { userId, error: String(err) });
      }
    }
  }
}
