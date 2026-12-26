// `!groupstats` - painel de atividade do grupo.
import type { CommandContext } from '../contracts.js';
import { shortJid }            from '../../../utils/jid.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, sql, i18n, argl } = ctx;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.groupstats.help'));
    return;
  }

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const group  = await sql.groups.findById(chatId);

  if ((group?.leveling ?? 0) !== 1) {
    await session.reply(message, i18n.t('command.groupstats.needs_leveling'));
    return;
  }

  const [stats, top] = await Promise.all([
    sql.leveling.groupStats(chatId, 'default'),
    sql.leveling.topByGroup(chatId, 'default', 5),
  ]);

  if (stats.memberCount === 0) {
    await session.reply(message, i18n.t('command.groupstats.empty'));
    return;
  }

  const topLines = top.map((r, idx) => `${idx + 1}º. @${shortJid(r.user_id)} — ${r.messages} msg(s), nível ${r.level}`);
  const lastActive = stats.lastActivityAt != null
    ? new Date(stats.lastActivityAt).toLocaleString('pt-BR')
    : '—';

  await session.replyWithMentions(
    message,
    i18n.t('command.groupstats.panel', {
      members:      String(stats.memberCount),
      messages:     String(stats.totalMessages),
      xp:           String(stats.totalXp),
      lastActive,
      top:          topLines.join('\n'),
    }),
    top.map((r) => r.user_id),
  );
}

export const meta = {
  name:          'groupstats',
  aliases:       ['groupstats', 'estatisticasgrupo', 'painelgrupo'],
  description:   'Painel de atividade do grupo — mensagens, XP total e membros mais ativos (requer !leveling ativo).',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!groupstats',
  category:      'utility',
} as const;

export default { handler, meta };
export { handler };
