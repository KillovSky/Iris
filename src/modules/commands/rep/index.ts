// `!rep` - reputação/karma entre membros.
//
// Uso:
//   !rep + @pessoa    → +1 de reputação
//   !rep - @pessoa    → -1 de reputação
//   !rep @pessoa      → mostra a reputação de alguém (ou a sua, sem menção)
//   !rep rank         → top 10 do grupo (por atividade recente de leveling)
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { shortJid }            from '../../../utils/jid.js';

const DAILY_LIMIT = 5;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, sender } = ctx;

  const sub = (args[0] ?? '').toLowerCase();

  if (ctx.argl.includes('--help')) {
    await session.reply(message, i18n.t('command.rep.help', { limit: String(DAILY_LIMIT) }));
    return;
  }

  if (sub === 'rank' || sub === 'ranking') {
    // O rank considera os usuários com maior XP global que têm karma.
    const top = await sql.users.topByXp('default', 50);
    const withKarma = await Promise.all(top.map(async (u) => ({
      id: u.id, karma: (await sql.users.getMeta(u.id, u.server)).karma ?? 0,
    })));
    const ranked = withKarma.filter((u) => u.karma !== 0).sort((a, b) => b.karma - a.karma).slice(0, 10);

    if (ranked.length === 0) {
      await session.reply(message, i18n.t('command.rep.empty_rank'));
      return;
    }

    const lines = ranked.map((u, idx) => `${idx + 1}º. @${shortJid(u.id)} — ${u.karma > 0 ? '+' : ''}${u.karma}`);
    await session.replyWithMentions(message, i18n.t('command.rep.rank', { list: lines.join('\n') }), ranked.map((u) => u.id));
    return;
  }

  if (sub === '+' || sub === '-') {
    const target = message.mentions?.[0];
    if (target == null) {
      await session.reply(message, usageTip('!rep + @pessoa', 'Ex: !rep + @fulano (ou !rep - @fulano)'));
      return;
    }
    if (target === sender.id) {
      await session.reply(message, i18n.t('command.rep.self'));
      return;
    }

    const giverMeta = await sql.users.getMeta(sender.id);
    const todayKey  = today();
    const given     = giverMeta.karmaGivenToday?.date === todayKey ? giverMeta.karmaGivenToday.count : 0;

    if (given >= DAILY_LIMIT) {
      await session.reply(message, i18n.t('command.rep.limit_reached', { limit: String(DAILY_LIMIT) }));
      return;
    }

    const delta = sub === '+' ? 1 : -1;
    const targetMeta = await sql.users.getMeta(target);
    const newKarma = (targetMeta.karma ?? 0) + delta;

    await sql.users.updateMeta(target, 'default', { karma: newKarma });
    await sql.users.updateMeta(sender.id, 'default', { karmaGivenToday: { date: todayKey, count: given + 1 } });

    await session.replyWithMentions(
      message,
      i18n.t(delta > 0 ? 'command.rep.given_positive' : 'command.rep.given_negative', {
        target: `@${shortJid(target)}`, total: String(newKarma),
      }),
      [target],
    );
    return;
  }

  // consulta simples
  const target = message.mentions?.[0] ?? sender.id;
  const meta = await sql.users.getMeta(target);
  const karma = meta.karma ?? 0;

  await session.replyWithMentions(
    message,
    i18n.t('command.rep.view', { target: `@${shortJid(target)}`, karma: String(karma) }),
    [target],
  );
}

export const meta = {
  name:          'rep',
  aliases:       ['rep', 'reputacao', 'karma'],
  description:   'Reputação/karma entre membros do grupo — !rep + @pessoa, !rep - @pessoa, !rep rank.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!rep + @pessoa | - @pessoa | @pessoa | rank',
  category:      'social',
} as const;

export default { handler, meta };
export { handler };
