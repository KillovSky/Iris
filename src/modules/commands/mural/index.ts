// `!mural` - quadro de avisos fixo do grupo.
//
// Uso:
//   !mural fixar <texto>   → substitui o aviso atual (mod+)
//   !mural ver             → mostra o aviso atual
//   !mural limpar          → remove o aviso (mod+)
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? 'ver').toLowerCase();

  if (sub === 'ver' || sub === 'show' || sub === '') {
    const meta = await sql.groups.getMeta(chatId);
    if (meta.mural == null) {
      await session.reply(message, i18n.t('command.mural.empty'));
      return;
    }
    await session.reply(message, i18n.t('command.mural.current', {
      text: meta.mural.text,
      date: new Date(meta.mural.updatedAt).toLocaleString('pt-BR'),
    }));
    return;
  }

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.mural.help'));
    return;
  }

  const isMod = await perms.hasLevel(sender.id, 'moderator');
  if (!isMod) {
    await session.reply(message, i18n.t('permissions.no_access'));
    return;
  }

  if (sub === 'limpar' || sub === 'clear' || sub === 'remover') {
    await sql.groups.upsert(chatId);
    await sql.groups.deleteMetaKey(chatId, 'default', 'mural');
    await session.reply(message, i18n.t('command.mural.cleared'));
    return;
  }

  if (sub === 'fixar' || sub === 'pin' || sub === 'set') {
    const text = args.slice(1).join(' ').trim();
    if (text === '') {
      await session.reply(message, usageTip('!mural fixar <texto>', 'Ex: !mural fixar Reunião sexta às 19h.'));
      return;
    }
    if (text.length > 1000) {
      await session.reply(message, i18n.t('command.mural.too_long'));
      return;
    }

    await sql.groups.upsert(chatId);
    await sql.groups.setMeta(chatId, 'default', {
      mural: { text, author: sender.id, updatedAt: Date.now() },
    });
    await session.reply(message, i18n.t('command.mural.pinned'));
    return;
  }

  await session.reply(message, i18n.t('command.mural.help'));
}

export const meta = {
  name:          'mural',
  aliases:       ['mural', 'quadro-de-avisos', 'pin'],
  description:   'Quadro de avisos fixo do grupo — sempre visível com !mural ver.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!mural fixar <texto> | ver | limpar',
  category:      'social',
} as const;

export default { handler, meta };
export { handler };
