// Gerenciamento do antilink por grupo.
//
// Subcomandos:
//   !antilink on           → ativa antilink (exclui convite + remove quem mandou)
//   !antilink off          → desativa antilink
//   !antilink status       → mostra configuração atual
//   !antilink --help       → ajuda
import type { CommandModule, CommandContext } from '../contracts.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, sql, chat, perms, i18n } = ctx;
  const chatId  = message.chat.id;
  const isGroup = message.chat.isGroup;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.antilink.help'));
    return;
  }

  if (!isGroup) {
    await session.reply(message, i18n.t('extras.only_groups'));
    return;
  }

  if (!chat.isBotAdmin) {
    await session.reply(message, i18n.t('extras.bot_not_admin'));
    return;
  }

  const permLevel = await perms.getLevel(message.sender.id);
  if (!permLevel.isModerator && !permLevel.isOwner) {
    await session.reply(message, i18n.t('extras.no_permission'));
    return;
  }

  const sub = argl[0]?.toLowerCase() ?? 'status';

  if (sub === 'on' || sub === 'ativar' || sub === 'enable') {
    await sql.groups.update(chatId, 'default', { antilink: 1 });
    await session.reply(message, i18n.t('command.antilink.enabled'));
    return;
  }

  if (sub === 'off' || sub === 'desativar' || sub === 'disable') {
    await sql.groups.update(chatId, 'default', { antilink: 0 });
    await session.reply(message, i18n.t('command.antilink.disabled'));
    return;
  }

  // Status
  const group  = await sql.groups.findById(chatId, 'default');
  const active = Boolean(group?.antilink);
  await session.reply(message, i18n.t('command.antilink.status', {
    state: active ? i18n.t('command.antilink.active') : i18n.t('command.antilink.inactive'),
  }));
}

export const meta = {
  name:        'Antilink',
  aliases:     ['antilink', 'anti-link', 'nolink', 'semlink'],
  description: 'Ativa/desativa a exclusão automática de links de convite de outros grupos.',
  usage:       '!antilink on | !antilink off | !antilink status',
  requiredLevel: 'moderator' as const,
  category:    'moderation',
} as const;

export default { handler, meta } satisfies CommandModule;