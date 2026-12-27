// Ativa ou desativa conteúdo adulto (NSFW) no grupo.

import type { CommandModule, CommandContext } from '../contracts.js';
import { groupOnlyReply }                     from '../../../utils/dialogue.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, perms } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, await groupOnlyReply(ctx.sql, i18n));
    return;
  }

  const userId  = message.sender.id;
  const chatId  = message.chat.id;
  const isAdmin = perms.isOwner(userId) || await perms.hasLevel(userId, 'moderator');

  if (ctx.argl.includes('--help')) {
    await session.reply(message, i18n.t('command.nsfw.help'));
    return;
  }

  if (!isAdmin) {
    await session.reply(message, i18n.t('errors.no_permission'));
    return;
  }

  await sql.groups.upsert(chatId);

  const sub = args[0]?.toLowerCase();
  if (sub === 'on' || sub === 'ativar' || sub === 'enable') {
    await sql.groups.update(chatId, 'default', { nsfw: 1 });
    await session.reply(message, i18n.t('command.nsfw.on'));
    return;
  }
  if (sub === 'off' || sub === 'desativar' || sub === 'disable') {
    await sql.groups.update(chatId, 'default', { nsfw: 0 });
    await session.reply(message, i18n.t('command.nsfw.off'));
    return;
  }

  const group   = await sql.groups.findById(chatId, 'default');
  const status  = (group?.nsfw ?? 0) !== 0 ? '🔞 Ativo' : '✅ Inativo';
  await session.reply(message, i18n.t('command.nsfw.status', { status }));
}

export const meta = {
  name:          'nsfw',
  aliases:       ['nsfw', 'adulto', 'adult'],
  description:   'Ativa ou desativa conteúdo adulto (NSFW) no grupo.',
  requiredLevel: 'moderator' as const,
  groupOnly:     true,
  usage:         '!nsfw [on|off]',
  category:      'moderation',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
