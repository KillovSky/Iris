// `!kudos` - quadro de elogios / mural da fama do grupo.
//
// Uso:
//   !kudos @pessoa <motivo>   → registra um elogio
//   !kudos ranking            → top 10 mais elogiados
//   !kudos limpar             → zera o quadro (mod+)
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { formatMention, shortJid } from '../../../utils/jid.js';

const MAX_ENTRIES   = 500; // teto de segurança pra não crescer o JSON indefinidamente
const COOLDOWN_MS   = 60_000; // 1 elogio por minuto por autor, evita flood de auto-elogio em massa

const lastPraiseAt = new Map<string, number>(); // chave: `${chatId}:${authorId}`

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.elogiar.help'));
    return;
  }

  if (sub === 'ranking' || sub === 'rank') {
    const meta = await sql.groups.getMeta(chatId);
    const entries = meta.praiseBoard?.entries ?? [];
    if (entries.length === 0) {
      await session.reply(message, i18n.t('command.elogiar.empty'));
      return;
    }

    const counts = new Map<string, number>();
    for (const e of entries) counts.set(e.to, (counts.get(e.to) ?? 0) + 1);

    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const lines = top.map(([uid, count], idx) => `${idx + 1}º. @${shortJid(uid)} — ${count} elogio(s)`);

    await session.replyWithMentions(
      message,
      i18n.t('command.elogiar.ranking', { list: lines.join('\n') }),
      top.map(([uid]) => uid),
    );
    return;
  }

  if (sub === 'limpar' || sub === 'clear') {
    const isMod = await perms.hasLevel(sender.id, 'moderator');
    if (!isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    await sql.groups.upsert(chatId);
    await sql.groups.setMeta(chatId, 'default', { praiseBoard: { entries: [] } });
    await session.reply(message, i18n.t('command.elogiar.cleared'));
    return;
  }

  // registrar um elogio
  const target = message.mentions?.[0];
  const reason = args.slice(1).join(' ').trim();

  if (target == null) {
    await session.reply(message, usageTip(
      '!kudos @pessoa <motivo>',
      'Ex: !kudos @fulano por ajudar todo mundo hoje | !kudos ranking',
    ));
    return;
  }

  if (target === sender.id) {
    await session.reply(message, i18n.t('command.elogiar.self'));
    return;
  }

  const cooldownKey = `${chatId}:${sender.id}`;
  const last = lastPraiseAt.get(cooldownKey) ?? 0;
  if (Date.now() - last < COOLDOWN_MS) {
    await session.reply(message, i18n.t('command.elogiar.cooldown'));
    return;
  }

  await sql.groups.upsert(chatId);
  const meta    = await sql.groups.getMeta(chatId);
  const entries = meta.praiseBoard?.entries ?? [];

  entries.push({ to: target, from: sender.id, reason: reason !== '' ? reason : '—', at: Date.now() });
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES); // FIFO trim

  await sql.groups.setMeta(chatId, 'default', { praiseBoard: { entries } });
  lastPraiseAt.set(cooldownKey, Date.now());

  await session.replyWithMentions(
    message,
    i18n.t('command.elogiar.registered', { target: formatMention(target), reason: reason !== '' ? reason : '—' }),
    [target],
  );
}

export const meta = {
  name:          'kudos',
  aliases:       ['kudos', 'parabenizar', 'famadogrupo'],
  description:   'Registra um elogio a alguém do grupo, com ranking dos mais elogiados.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!kudos @pessoa <motivo> | ranking | limpar',
  category:      'social',
} as const;

export default { handler, meta };
export { handler };
