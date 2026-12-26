// Pesca - lance rápido, sem sessão de espera (diferente de `!mine`).
//
// Subcomandos:
//   !pescar               → lança a vara (precisa de vara com durabilidade)
//   !pescar varas         → lista varas disponíveis
//   !pescar comprar <vara>→ compra uma vara
//   !pescar top           → ranking de maiores pescadores do grupo
//   !pescar --help         → ajuda
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid } from '../../../utils/jid.js';
import {
  RODS, getRod, FISH, rollFish, rollValue,
  CAST_COOLDOWN_SEC, formatCooldown,
} from '../../../utils/modules/fishing.js';
import { reportMissionProgress } from '../../../utils/modules/missions.js';
import { getVipRewardMultiplier, getCooldownReduction } from '../../../utils/modules/effects.js';
import { reportSeasonScore } from '../../../utils/modules/season.js';
import { applyGodparentBonus } from '../../../utils/modules/godparent.js';

const SERVER = 'default';

interface RodInventoryRow { rod: string; durability: number; }
interface FishingStateRow { last_cast_at: number; total_catches: number; total_earnings: number; best_catch: string; }

async function getBestRod(ctx: CommandContext, userId: string): Promise<RodInventoryRow | undefined> {
  const rows = await ctx.sql.extras.query<RodInventoryRow>(
    `SELECT rod, durability FROM fishing_rods WHERE user_id = ? AND server = ? AND durability > 0`,
    [userId, SERVER],
  );
  if (rows.length === 0) return undefined;
  // Usa sempre a vara mais forte disponível (maior valueMult).
  return rows.reduce((best, cur) => {
    const bestDef = getRod(best.rod);
    const curDef  = getRod(cur.rod);
    return (curDef?.valueMult ?? 0) > (bestDef?.valueMult ?? 0) ? cur : best;
  });
}

async function getState(ctx: CommandContext, userId: string): Promise<FishingStateRow> {
  const row = await ctx.sql.extras.queryOne<FishingStateRow>(
    `SELECT last_cast_at, total_catches, total_earnings, best_catch FROM fishing_state WHERE user_id = ? AND server = ?`,
    [userId, SERVER],
  );
  return row ?? { last_cast_at: 0, total_catches: 0, total_earnings: 0, best_catch: '' };
}

async function handleCast(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;

  const rod = await getBestRod(ctx, userId);
  if (rod == null) {
    await session.reply(message, i18n.t('command.pescar.no_rod', {
      list: RODS.map((r) => r.id).join(', '),
    }));
    return;
  }
  const rodDef = getRod(rod.rod)!;

  const state   = await getState(ctx, userId);
  const now     = Math.floor(Date.now() / 1_000);
  const elapsed = now - state.last_cast_at;
  const reduction = await getCooldownReduction(userId, SERVER, sql.general);
  const effectiveCooldown = Math.round(CAST_COOLDOWN_SEC * (1 - reduction));
  if (elapsed < effectiveCooldown) {
    await session.reply(message, i18n.t('command.pescar.cooldown', {
      remaining: formatCooldown(effectiveCooldown - elapsed),
    }));
    return;
  }

  const fish  = rollFish(rodDef.luckBonus);
  const vipMult = await getVipRewardMultiplier(userId, SERVER, sql.general);
  const value = Math.round(rollValue(fish, rodDef.valueMult) * vipMult);

  // Desgasta a vara; remove do inventário se quebrar.
  const newDurability = rod.durability - 1;
  if (newDurability <= 0) {
    await sql.extras.execute(`DELETE FROM fishing_rods WHERE user_id = ? AND server = ? AND rod = ?`, [userId, SERVER, rod.rod]);
  } else {
    await sql.extras.execute(
      `UPDATE fishing_rods SET durability = ? WHERE user_id = ? AND server = ? AND rod = ?`,
      [newDurability, userId, SERVER, rod.rod],
    );
  }

  if (value > 0) {
    await sql.users.upsert(userId);
    await sql.users.addCoins(userId, SERVER, value);
  }

  const isBestEver = value > 0 && rarityRank(fish.rarity) >= rarityRank(bestCatchRarity(state.best_catch));
  await sql.extras.execute(
    `INSERT INTO fishing_state (user_id, server, last_cast_at, total_catches, total_earnings, best_catch)
     VALUES (?, ?, ?, 1, ?, ?)
     ON CONFLICT(user_id, server) DO UPDATE SET
       last_cast_at = ?, total_catches = total_catches + 1, total_earnings = total_earnings + ?,
       best_catch = CASE WHEN ? THEN ? ELSE best_catch END`,
    [userId, SERVER, now, value, isBestEver ? fish.id : state.best_catch,
     now, value, isBestEver ? 1 : 0, fish.id],
  );

  const brokeMsg = newDurability <= 0 ? ctx.i18n.t('command.pescar.rod_broke', { rod: rodDef.name }) : '';
  await reportMissionProgress(userId, SERVER, 'fish_catch', 1, sql.general);
  await reportSeasonScore(userId, SERVER, value, sql.general);
  await applyGodparentBonus(userId, SERVER, value, sql.general, async (pid, amt) => {
    await sql.users.upsert(pid);
    await sql.users.addCoins(pid, SERVER, amt);
  });

  await session.reply(message, i18n.t(
    value > 0 ? 'command.pescar.caught' : 'command.pescar.caught_junk',
    {
      emoji: fish.emoji, name: fish.name, rarity: fish.rarity, value: value.toLocaleString('pt-BR'),
      rod: `${rodDef.emoji} ${rodDef.name}`, durability: newDurability, broke: brokeMsg,
    },
  ));
}

function rarityRank(r: string): number {
  return ['lixo', 'comum', 'incomum', 'raro', 'épico', 'lendário'].indexOf(r);
}
function bestCatchRarity(fishId: string): string {
  return FISH.find((f) => f.id === fishId)?.rarity ?? 'lixo';
}

async function handleRodsList(ctx: CommandContext): Promise<void> {
  const { session, message, i18n } = ctx;
  const lines = RODS.map((r) =>
    `${r.emoji} *${r.name}* (\`${r.id}\`) — durabilidade ${r.durability} — valor ×${r.valueMult} — sorte +${r.luckBonus}pp — 💰 ${r.price.toLocaleString('pt-BR')}`
  );
  await session.reply(message, i18n.t('command.pescar.rods_list', { list: lines.join('\n') }));
}

async function handleBuyRod(ctx: CommandContext, userId: string, rodId: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const rodDef = getRod(rodId);
  if (rodDef == null) {
    await session.reply(message, i18n.t('command.pescar.invalid_rod', { list: RODS.map((r) => r.id).join(', ') }));
    return;
  }

  const user = await sql.users.upsert(userId);
  if (user.coins < rodDef.price) {
    await session.reply(message, i18n.t('command.pescar.not_enough_coins', {
      cost: rodDef.price.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
    }));
    return;
  }

  await sql.users.addCoins(userId, SERVER, -(rodDef.price));
  await sql.extras.execute(
    `INSERT INTO fishing_rods (user_id, server, rod, durability) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, server, rod) DO UPDATE SET durability = durability + excluded.durability`,
    [userId, SERVER, rodDef.id, rodDef.durability],
  );

  await session.reply(message, i18n.t('command.pescar.rod_bought', {
    emoji: rodDef.emoji, name: rodDef.name, durability: rodDef.durability, cost: rodDef.price.toLocaleString('pt-BR'),
  }));
}

async function handleTop(ctx: CommandContext): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const rows = await sql.extras.query<{ user_id: string; total_earnings: number; total_catches: number }>(
    `SELECT user_id, total_earnings, total_catches FROM fishing_state WHERE server = ? ORDER BY total_earnings DESC LIMIT 10`,
    [SERVER],
  ).catch(() => []);

  if (rows.length === 0) {
    await session.reply(message, i18n.t('command.pescar.no_ranking'));
    return;
  }

  const MEDALS = ['🥇', '🥈', '🥉'];
  const list = rows.map((r, i) =>
    `${MEDALS[i] ?? `${i + 1}.`} @${shortJid(r.user_id)}: ${r.total_earnings.toLocaleString('pt-BR')} coins (${r.total_catches} pescarias)`
  ).join('\n');

  await session.sendText(message.chat.id, i18n.t('command.pescar.top', { list }),
    { mentions: rows.map((r) => r.user_id), quotedMessage: message });
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const userId = message.sender.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (['varas', 'rods', 'lojas'].includes(sub)) { await handleRodsList(ctx); return; }
  if (['comprar', 'buy'].includes(sub))         { await handleBuyRod(ctx, userId, args[1] ?? ''); return; }
  if (['top', 'ranking'].includes(sub))         { await handleTop(ctx); return; }
  if (sub === '--help' || sub === 'help' || sub === 'ajuda') {
    await session.reply(message, i18n.t('command.pescar.help'));
    return;
  }

  await handleCast(ctx, userId);
}

export const meta = {
  name:          'pescar',
  aliases:       ['pescar', 'fish', 'pesca', 'fishing'],
  description:   'Pesque peixes (e alguns tesouros) e venda automaticamente por coins.',
  category:      'games',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!pescar | varas | comprar <vara> | top',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
