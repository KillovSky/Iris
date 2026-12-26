// Mineração.
// !mine start <picareta>   - inicia uma sessão de mineração
// !mine check              - resgata ganhos se o tempo acabou
// !mine status             - exibe sessão ativa atual
// !mine pickaxes           - lista as picaretas

import type { CommandModule, CommandContext } from '../contracts.js';
import {
  PICKAXES,
  PICKAXE_IDS,
  getPickaxe,
  calculateMiningGains,
  formatMiningRemaining,
  DEFAULT_MINING_CONFIG,
} from '../../../utils/modules/mining.js';
import { getXpBoostMultiplier } from '../../../utils/modules/effects.js';
import { MAX_WAREHOUSE_LEVEL, getWarehouseLevel } from '../../../utils/modules/warehouse.js';

async function handleStart(
  ctx:         CommandContext,
  userId:      string,
  server:      string,
  pickaxeName: string,
): Promise<void> {
  const { session, message, sql, i18n } = ctx;

  const pickDef = getPickaxe(pickaxeName);
  if (pickDef == null) {
    await session.reply(message, i18n.t('mining.invalid_pickaxe', { valid: PICKAXE_IDS.join(', ') }));
    return;
  }

  const db = sql.extras;

  const areaRow = await db.queryOne<{ quantity: number }>(
    `SELECT quantity FROM inventories WHERE user_id = ? AND item_id = 'mining_area'`,
    [userId],
  );
  if (areaRow == null || areaRow.quantity <= 0) {
    await session.reply(message, i18n.t('mining.no_area'));
    return;
  }

  const pickRow = await db.queryOne<{ durability: number }>(
    `SELECT durability FROM pickaxe_inventory WHERE user_id = ? AND server = ? AND pickaxe = ?`,
    [userId, server, pickDef.id],
  );
  if (pickRow == null || pickRow.durability <= 0) {
    await session.reply(message, i18n.t('mining.no_pickaxe', { pickaxe: pickDef.id }));
    return;
  }

  const existing = await db.queryOne<{ active: number }>(
    `SELECT active FROM mining_sessions WHERE user_id = ? AND server = ?`,
    [userId, server],
  );
  if (existing?.active === 1) {
    await session.reply(message, i18n.t('mining.already_mining'));
    return;
  }

  const gains    = calculateMiningGains(pickDef.power, DEFAULT_MINING_CONFIG);
  const now      = Math.floor(Date.now() / 1000);
  const finishAt = now + DEFAULT_MINING_CONFIG.miningTimeHours * 3600;
  const maxVal   = Math.floor(
    DEFAULT_MINING_CONFIG.minMiningWin * pickDef.power * DEFAULT_MINING_CONFIG.miningRateWin,
  );

  await db.execute(
    `INSERT INTO mining_sessions
       (user_id, server, pickaxe, power, started_at, finish_at,
        gain_dima, gain_rubi, gain_iron, gain_gold, gain_stone, gain_wood, gain_xp, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT(user_id, server) DO UPDATE SET
       pickaxe=excluded.pickaxe, power=excluded.power,
       started_at=excluded.started_at, finish_at=excluded.finish_at,
       gain_dima=excluded.gain_dima, gain_rubi=excluded.gain_rubi,
       gain_iron=excluded.gain_iron, gain_gold=excluded.gain_gold,
       gain_stone=excluded.gain_stone, gain_wood=excluded.gain_wood, gain_xp=excluded.gain_xp,
       active=1`,
    [userId, server, pickDef.id, pickDef.power, now, finishAt,
     gains.dima, gains.rubi, gains.iron, gains.gold, gains.stone, gains.wood, gains.xp],
  );

  await session.reply(message, i18n.t('mining.started', {
    pickaxe:    pickDef.emoji + ' ' + pickDef.id.toUpperCase(),
    durability: String(pickRow.durability),
    finishAt:   new Date(finishAt * 1000).toLocaleString('pt-BR'),
    rate:       `${(DEFAULT_MINING_CONFIG.miningRateWin * pickDef.power * 100).toFixed(0)}%`,
    minWin:     String(DEFAULT_MINING_CONFIG.minMiningWin),
    maxWin:     String(maxVal),
    xp:         String(gains.xp),
  }));
}

async function handleCheck(ctx: CommandContext, userId: string, server: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const db  = sql.extras;
  const now = Math.floor(Date.now() / 1000);

  const row = await db.queryOne<{
    pickaxe: string; power: number; finish_at: number; active: number;
    gain_dima: number; gain_rubi: number; gain_iron: number;
    gain_gold: number; gain_stone: number; gain_wood: number; gain_xp: number;
  }>(
    `SELECT * FROM mining_sessions WHERE user_id = ? AND server = ?`,
    [userId, server],
  );

  if (row?.active !== 1) {
    await session.reply(message, i18n.t('mining.no_active_session'));
    return;
  }
  if (now < row.finish_at) {
    await session.reply(message, i18n.t('mining.not_finished', {
      remaining: formatMiningRemaining(row.finish_at - now),
    }));
    return;
  }

  await db.execute(`UPDATE mining_sessions SET active = 0 WHERE user_id = ? AND server = ?`, [userId, server]);
  await db.execute(
    `UPDATE pickaxe_inventory SET durability = durability - 1 WHERE user_id = ? AND server = ? AND pickaxe = ?`,
    [userId, server, row.pickaxe],
  );
  await db.execute(
    `DELETE FROM pickaxe_inventory WHERE user_id = ? AND server = ? AND pickaxe = ? AND durability <= 0`,
    [userId, server, row.pickaxe],
  );

  await sql.leveling.upsert(userId, 'global').catch(() => null);
  const xpBoost = await getXpBoostMultiplier(userId, server, sql.general).catch(() => 1);
  const boostedXp = Math.round(row.gain_xp * xpBoost);
  await sql.leveling.addXp(userId, 'global', server, boostedXp).catch(() => null);

  const whRow = await sql.extras.queryOne<{ level: number }>(
    `SELECT level FROM warehouse WHERE user_id = ? AND server = ?`, [userId, server],
  ).catch(() => undefined);
  const whBonus = getWarehouseLevel(whRow?.level ?? 0).yieldBonus;
  const dima  = Math.round(row.gain_dima  * whBonus);
  const rubi  = Math.round(row.gain_rubi  * whBonus);
  const iron  = Math.round(row.gain_iron  * whBonus);
  const gold  = Math.round(row.gain_gold  * whBonus);
  const stone = Math.round(row.gain_stone * whBonus);
  const wood  = Math.round(row.gain_wood  * whBonus);

  await sql.general.execute(
    `UPDATE leveling SET diamond=diamond+?,rubi=rubi+?,iron=iron+?,gold=gold+?,stone=stone+?,wood=wood+?
     WHERE user_id=? AND group_id='global' AND server=?`,
    [dima, rubi, iron, gold, stone, wood, userId, server],
  );

  const pickDef = getPickaxe(row.pickaxe);
  await session.reply(message, i18n.t('mining.finished', {
    pickaxe: (pickDef?.emoji ?? '⛏️') + ' ' + row.pickaxe.toUpperCase(),
    dima:    String(dima),
    rubi:    String(rubi),
    stone:   String(stone),
    gold:    String(gold),
    iron:    String(iron),
    wood:    String(wood),
    xp:      String(boostedXp),
  }));
}

async function handleStatus(ctx: CommandContext, userId: string, server: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const now = Math.floor(Date.now() / 1000);

  const row = await sql.extras.queryOne<{
    pickaxe: string; finish_at: number; active: number;
    gain_dima: number; gain_rubi: number; gain_iron: number;
    gain_gold: number; gain_stone: number; gain_wood: number; gain_xp: number;
  }>(`SELECT * FROM mining_sessions WHERE user_id = ? AND server = ?`, [userId, server]);

  if (row?.active !== 1) {
    await session.reply(message, i18n.t('mining.no_active_session'));
    return;
  }

  const pickDef = getPickaxe(row.pickaxe);
  await session.reply(message, i18n.t('mining.status', {
    pickaxe:  (pickDef?.emoji ?? '⛏️') + ' ' + row.pickaxe.toUpperCase(),
    finishAt: new Date(row.finish_at * 1000).toLocaleString('pt-BR'),
    remaining: row.finish_at > now ? formatMiningRemaining(row.finish_at - now) : '00:00:00',
    dima:  String(row.gain_dima),
    rubi:  String(row.gain_rubi),
    stone: String(row.gain_stone),
    gold:  String(row.gain_gold),
    iron:  String(row.gain_iron),
    wood:  String(row.gain_wood),
    xp:    String(row.gain_xp),
  }));
}

async function handlePickaxes(ctx: CommandContext): Promise<void> {
  const { session, message, i18n } = ctx;
  const lines = PICKAXE_IDS.map((id) => {
    const p = PICKAXES[id]!;
    return `${p.emoji} *${id.toUpperCase()}* - poder: ${p.power} | dur: ${p.durability} | 💰 ${p.shopPrice} coins`;
  });
  await session.reply(message, [i18n.t('mining.pickaxes_title'), '', ...lines, '', i18n.t('mining.buy_hint')].join('\n'));
}

async function handleBuy(
  ctx: CommandContext, userId: string, server: string, pickaxeName: string,
): Promise<void> {
  const { session, message, sql, i18n } = ctx;

  const pickDef = getPickaxe(pickaxeName);
  if (pickDef == null) {
    await session.reply(message, i18n.t('mining.invalid_pickaxe', { valid: PICKAXE_IDS.join(', ') }));
    return;
  }

  const user = await sql.users.findById(userId, server);
  if (user == null || user.coins < pickDef.shopPrice) {
    await session.reply(message, i18n.t('mining.insufficient_coins', {
      need: String(pickDef.shopPrice),
      have: String(user?.coins ?? 0),
    }));
    return;
  }

  await sql.users.addCoins(userId, server, -(pickDef.shopPrice));
  await sql.extras.execute(
    `INSERT INTO pickaxe_inventory (user_id, server, pickaxe, durability) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, server, pickaxe) DO UPDATE SET durability = durability + excluded.durability`,
    [userId, server, pickDef.id, pickDef.durability],
  );

  await session.reply(message, i18n.t('mining.bought', {
    pickaxe:    pickDef.emoji + ' ' + pickDef.id.toUpperCase(),
    durability: String(pickDef.durability),
    cost:       String(pickDef.shopPrice),
  }));
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const userId = message.sender.id;
  const server = 'default';
  const sub    = (args[0] ?? '').toLowerCase();
  const arg2   = (args[1] ?? '').toLowerCase();

  if (sub === "" || sub === '--help') { await session.reply(message, i18n.t('mining.help')); return; }

  switch (sub) {
    case 'start': case 'iniciar':
      await handleStart(ctx, userId, server, arg2); break;
    case 'check': case 'coletar': case 'claim':
      await handleCheck(ctx, userId, server); break;
    case 'status':
      await handleStatus(ctx, userId, server); break;
    case 'pickaxes': case 'picaretas':
      await handlePickaxes(ctx); break;
    case 'buy': case 'comprar':
      await handleBuy(ctx, userId, server, arg2); break;
    case 'armazem': case 'armazém': case 'warehouse':
      await handleWarehouse(ctx, userId, server, arg2); break;
    default:
      await session.reply(message, i18n.t('mining.help'));
  }
}

async function handleWarehouse(ctx: CommandContext, userId: string, server: string, arg: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  await sql.extras.execute(`
    CREATE TABLE IF NOT EXISTS warehouse (
      user_id TEXT NOT NULL, server TEXT NOT NULL DEFAULT 'default', level INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, server)
    )
  `).catch(() => void 0);

  const row = await sql.extras.queryOne<{ level: number }>(
    `SELECT level FROM warehouse WHERE user_id = ? AND server = ?`, [userId, server],
  ).catch(() => undefined);
  const currentLevel = row?.level ?? 0;

  if (arg !== 'upgrade' && arg !== 'melhorar') {
    const current = getWarehouseLevel(currentLevel);
    const next     = currentLevel < MAX_WAREHOUSE_LEVEL ? getWarehouseLevel(currentLevel + 1) : null;
    await session.reply(message, i18n.t('mining.warehouse_status', {
      level: currentLevel, max: MAX_WAREHOUSE_LEVEL, bonus: Math.round((current.yieldBonus - 1) * 100),
      next: next != null
        ? i18n.t('mining.warehouse_next', { price: next.price.toLocaleString('pt-BR'), bonus: Math.round((next.yieldBonus - 1) * 100) })
        : i18n.t('mining.warehouse_maxed'),
    }));
    return;
  }

  if (currentLevel >= MAX_WAREHOUSE_LEVEL) {
    await session.reply(message, i18n.t('mining.warehouse_maxed'));
    return;
  }

  const next = getWarehouseLevel(currentLevel + 1);
  const user = await sql.users.upsert(userId);
  if (user.coins < next.price) {
    await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
      cost: next.price.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
    }));
    return;
  }

  await sql.users.addCoins(userId, server, -(next.price));
  await sql.extras.execute(
    `INSERT INTO warehouse (user_id, server, level) VALUES (?, ?, ?)
     ON CONFLICT(user_id, server) DO UPDATE SET level = ?`,
    [userId, server, next.level, next.level],
  );

  await session.reply(message, i18n.t('mining.warehouse_upgraded', {
    level: next.level, bonus: Math.round((next.yieldBonus - 1) * 100), cost: next.price.toLocaleString('pt-BR'),
  }));
}

export const meta = {
  name:          'mine',
  aliases:       ['mine', 'minerar', 'mining'],
  description:   'Sistema de mineração com picaretas e materiais',
  category:      'economy',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!mine <start|check|status|pickaxes|buy|armazem> [arg]',
};

export const module: CommandModule = { handler, meta };
export default module;
