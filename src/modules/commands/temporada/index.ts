// Temporadas - ranking mensal cumulativo (pontuação = coins ganhos em
// pesca/fazenda/tesouro/pets/loja durante o mês).
//
//   !temporada           → ranking do mês atual + seu resgate pendente (se houver)
//   !temporada resgatar  → resgata a recompensa do mês anterior (se elegível)
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid } from '../../../utils/jid.js';
import {
  currentSeasonKey, previousSeasonKey, daysRemainingInSeason,
  getSeasonLeaderboard, getUserRank, getUserScore, isClaimed, markSeasonClaimed,
  SEASON_REWARDS,
} from '../../../utils/modules/season.js';

const SERVER = 'default';

async function handleStatus(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const chatId = message.chat.id;
  const key    = currentSeasonKey();

  const top   = await getSeasonLeaderboard(SERVER, key, sql.general, 10);
  const rank  = await getUserRank(userId, SERVER, key, sql.general);
  const score = await getUserScore(userId, SERVER, key, sql.general);

  const MEDALS = ['🥇', '🥈', '🥉'];
  const list = top.length > 0
    ? top.map((r, i) => `${MEDALS[i] ?? `${i + 1}.`} @${shortJid(r.user_id)}: ${r.score.toLocaleString('pt-BR')} pts`).join('\n')
    : i18n.t('command.temporada.no_scores');

  const yourLine = rank != null
    ? i18n.t('command.temporada.your_line', { rank, score: score.toLocaleString('pt-BR') })
    : i18n.t('command.temporada.no_rank');

  // Checa se tem recompensa pendente da temporada ANTERIOR.
  const prevKey  = previousSeasonKey();
  const prevRank = await getUserRank(userId, SERVER, prevKey, sql.general);
  const prevClaimed = prevRank != null ? await isClaimed(userId, SERVER, prevKey, sql.general) : true;
  const pendingReward = prevRank != null && prevRank <= 3 && !prevClaimed ? SEASON_REWARDS[prevRank] : null;

  await session.sendText(chatId, i18n.t('command.temporada.status', {
    key, days: daysRemainingInSeason(), list, your_line: yourLine,
    pending: pendingReward != null
      ? i18n.t('command.temporada.pending_reward', { rank: prevRank ?? 0, reward: pendingReward.toLocaleString('pt-BR') })
      : '',
  }), { mentions: top.map((r) => r.user_id), quotedMessage: message });
}

async function handleClaim(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const prevKey = previousSeasonKey();
  const rank    = await getUserRank(userId, SERVER, prevKey, sql.general);

  if (rank == null || rank > 3) {
    await session.reply(message, i18n.t('command.temporada.not_eligible'));
    return;
  }
  if (await isClaimed(userId, SERVER, prevKey, sql.general)) {
    await session.reply(message, i18n.t('command.temporada.already_claimed'));
    return;
  }

  const reward = SEASON_REWARDS[rank]!;
  await markSeasonClaimed(userId, SERVER, prevKey, sql.general);
  await sql.users.upsert(userId);
  await sql.users.addCoins(userId, SERVER, reward);

  await session.reply(message, i18n.t('command.temporada.claimed', {
    rank, reward: reward.toLocaleString('pt-BR'),
  }));
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const userId = message.sender.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (['resgatar', 'claim'].includes(sub)) { await handleClaim(ctx, userId); return; }
  if (sub === '--help' || sub === 'help' || sub === 'ajuda') {
    await session.reply(message, i18n.t('command.temporada.help'));
    return;
  }

  await handleStatus(ctx, userId);
}

export const meta = {
  name:          'temporada',
  aliases:       ['temporada', 'season', 'temporadas'],
  description:   'Ranking mensal (temporada): pontue jogando e dispute o top 3 do mês.',
  category:      'games',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!temporada | resgatar',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
