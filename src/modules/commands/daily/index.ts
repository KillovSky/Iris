// Recompensa diária - coins, XP e materiais por login.
//
// Uso:
//   !daily          → coleta a recompensa do dia
//   !diario         → alias PT-BR
//   !daily streak   → ver sua sequência atual
import type { CommandModule, CommandContext } from '../contracts.js';
import { isVip } from '../../../utils/modules/effects.js';

const COOLDOWN_MS     = 22 * 3_600_000; // 22h
const BASE_COINS      = 100;
const BASE_XP         = 50;
const STREAK_COINS    = 10;   // por dia de streak
const MAX_STREAK_BONUS= 300;
const WEEKLY_BONUS    = 500;  // a cada 7 dias consecutivos

interface DailyMeta { lastDaily?: number; streak?: number; totalCollected?: number; }

async function getDailyMeta(userId: string, ctx: CommandContext): Promise<DailyMeta> {
  const meta = await ctx.sql.users.getMeta(userId, 'default');
  return (meta['daily'] ?? {});
}

async function setDailyMeta(userId: string, ctx: CommandContext, data: DailyMeta): Promise<void> {
  await ctx.sql.users.updateMeta(userId, 'default', { daily: data });
}

function formatDuration(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h${m > 0 ? ` ${m}min` : ''}` : `${m}min`;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const userId = message.sender.id;
  const now    = Date.now();

  const sub = ctx.argl[0]?.toLowerCase();

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.daily.help'));
    return;
  }

  // Ver streak
  if (sub === 'streak' || sub === 'sequencia' || sub === 'recorde') {
    const dm = await getDailyMeta(userId, ctx);
    await session.reply(message, i18n.t('command.daily.streak_view', {
      streak: dm.streak ?? 0, total: (dm.totalCollected ?? 0).toLocaleString('pt-BR'),
    }));
    return;
  }

  // Coleta
  const dm = await getDailyMeta(userId, ctx);
  const last = dm.lastDaily ?? 0;
  const timeLeft = COOLDOWN_MS - (now - last);

  if (timeLeft > 0) {
    await session.reply(message, i18n.t('command.daily.already_collected', {
      time_left: formatDuration(timeLeft), streak: dm.streak ?? 0,
    }));
    return;
  }

  // Calcula streak
  const isConsecutive = last > 0 && (now - last) < 48 * 3_600_000;
  const streak        = isConsecutive ? (dm.streak ?? 0) + 1 : 1;

  // Calcula recompensa
  const streakBonus   = Math.min(streak * STREAK_COINS, MAX_STREAK_BONUS);
  const weeklyBonus   = streak % 7 === 0 ? WEEKLY_BONUS : 0;
  const vipActive     = await isVip(userId, 'default', ctx.sql.general).catch(() => false);
  const vipBonus      = vipActive ? Math.round((BASE_COINS + streakBonus + weeklyBonus) * 0.2) : 0;
  const totalCoins    = BASE_COINS + streakBonus + weeklyBonus + vipBonus;
  const totalXp       = BASE_XP + Math.floor(streak * 2);

  // Persiste
  await setDailyMeta(userId, ctx, {
    lastDaily:      now,
    streak,
    totalCollected: (dm.totalCollected ?? 0) + totalCoins,
  });

  // Aplica recompensas
  await ctx.sql.users.upsert(userId, 'default');
  await ctx.sql.general.execute(
    `UPDATE users SET coins = coins + ?, xp = xp + ?, updated_at = strftime('%s','now') WHERE id = ? AND server = ?`,
    [totalCoins, totalXp, userId, 'default'],
  );

  const lines = [
    i18n.t('command.daily.collected_title'),
    ``,
    i18n.t('command.daily.coins_line', { coins: BASE_COINS }),
    streakBonus > 0 ? i18n.t('command.daily.streak_bonus_line', { bonus: streakBonus }) : '',
    weeklyBonus > 0 ? i18n.t('command.daily.weekly_bonus_line', { bonus: WEEKLY_BONUS }) : '',
    vipBonus > 0 ? i18n.t('command.daily.vip_bonus_line', { bonus: vipBonus }) : '',
    i18n.t('command.daily.xp_line', { xp: totalXp }),
    ``,
    i18n.t('command.daily.total_line', { total: totalCoins }),
    i18n.t('command.daily.streak_line', { streak, plural: streak !== 1 ? 's' : '' }),
    streak % 7 === 6 ? i18n.t('command.daily.almost_weekly', { bonus: WEEKLY_BONUS }) : '',
  ].filter(Boolean).join('\n');

  await session.reactWork(message, '🎁');
  await session.reply(message, lines);
}

export const meta = {
  name:          'Daily',
  aliases:       ['daily','diario','diário','reward','recompensa','login','check-in','checkin'],
  description:   'Recompensa diária: coins e XP com sistema de streak!',
  requiredLevel: 'user' as const,
  usage:         '!daily | !daily streak',
  category:      'economy',
} as const;

export default { handler, meta } satisfies CommandModule;
