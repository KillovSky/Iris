// Missões diárias - 3 objetivos sorteados por dia, ligados a ações reais de outros sistemas
// (pesca, fazenda, pets, tesouro, loja).
//
//   !missoes            → mostra as missões de hoje e o progresso
//   !missoes resgatar <num> → resgata a recompensa de uma missão completa
import type { CommandModule, CommandContext } from '../contracts.js';
import {
  getOrAssignMissions, getClaimed, markClaimed, getProgress,
} from '../../../utils/modules/missions.js';

const SERVER = 'default';

function buildProgressBar(current: number, target: number, len = 10): string {
  const pct    = Math.min(1, current / Math.max(target, 1));
  const filled = Math.round(pct * len);
  return `[${'█'.repeat(filled)}${'░'.repeat(len - filled)}]`;
}

async function handleStatus(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const missions = await getOrAssignMissions(userId, SERVER, sql.general);
  const claimed  = new Set(await getClaimed(userId, SERVER, sql.general));

  const lines = await Promise.all(missions.map(async (m, idx) => {
    const progress = await getProgress(userId, SERVER, m.type, sql.general);
    const done      = progress >= m.target;
    const bar       = buildProgressBar(progress, m.target);

    if (claimed.has(m.type)) {
      return i18n.t('command.missoes.line_claimed', { num: idx + 1, emoji: m.emoji, label: m.label });
    }
    if (done) {
      return i18n.t('command.missoes.line_ready', { num: idx + 1, emoji: m.emoji, label: m.label, reward: m.reward.toLocaleString('pt-BR') });
    }
    return i18n.t('command.missoes.line_progress', {
      num: idx + 1, emoji: m.emoji, label: m.label, bar, progress, target: m.target, reward: m.reward.toLocaleString('pt-BR'),
    });
  }));

  await session.reply(message, i18n.t('command.missoes.status', { list: lines.join('\n\n') }));
}

async function handleClaim(ctx: CommandContext, userId: string, numArg: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const num = parseInt(numArg, 10);
  const missions = await getOrAssignMissions(userId, SERVER, sql.general);

  if (Number.isNaN(num) || num < 1 || num > missions.length) {
    await session.reply(message, i18n.t('command.missoes.invalid_num', { max: missions.length }));
    return;
  }

  const mission = missions[num - 1]!;
  const claimed = new Set(await getClaimed(userId, SERVER, sql.general));
  if (claimed.has(mission.type)) {
    await session.reply(message, i18n.t('command.missoes.already_claimed'));
    return;
  }

  const progress = await getProgress(userId, SERVER, mission.type, sql.general);
  if (progress < mission.target) {
    await session.reply(message, i18n.t('command.missoes.not_ready', {
      progress, target: mission.target,
    }));
    return;
  }

  await markClaimed(userId, SERVER, mission.type, sql.general);
  await sql.users.upsert(userId);
  await sql.users.addCoins(userId, SERVER, mission.reward);

  await session.reply(message, i18n.t('command.missoes.claimed', {
    emoji: mission.emoji, label: mission.label, reward: mission.reward.toLocaleString('pt-BR'),
  }));
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const userId = message.sender.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (['resgatar', 'claim', 'coletar'].includes(sub)) { await handleClaim(ctx, userId, args[1] ?? ''); return; }
  if (sub === '--help' || sub === 'help' || sub === 'ajuda') {
    await session.reply(message, i18n.t('command.missoes.help'));
    return;
  }

  await handleStatus(ctx, userId);
}

export const meta = {
  name:          'missoes',
  aliases:       ['missoes', 'missao', 'missions', 'diarias'],
  description:   'Missões diárias: 3 objetivos por dia, ligados a pesca, fazenda, pets, tesouro e loja.',
  category:      'games',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!missoes | resgatar <num>',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
