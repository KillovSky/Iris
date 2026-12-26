// Apaga mensagens.
import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue }                        from '../../../utils/dialogue.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, perms, sql, i18n, argl } = ctx;
  const senderId = message.sender.id;
  const botId    = session.botId ?? '';

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.deletar.help'));
    return;
  }

  const quoted = message.quotedMessage;
  if (quoted == null) {
    await session.reply(message, await getDialogue(sql, i18n, 'deletar', 'no_quoted', 'command.deletar.no_quoted'));
    return;
  }

  const quotedSenderId = quoted.sender.id;
  const quotedIsBot    = quotedSenderId === botId || quotedSenderId === '';

  const lvl    = await perms.getLevel(senderId);
  const canDel = quotedIsBot || lvl.isModerator || lvl.isOwner || ctx.chat.isAdmin;

  if (!canDel) {
    await session.reply(message, await getDialogue(sql, i18n, 'deletar', 'no_permission', 'command.deletar.no_permission'));
    return;
  }

  try {
    await session.deleteMessage(quoted);
  } catch {
    await session.reply(message, await getDialogue(sql, i18n, 'deletar', 'error', 'command.deletar.error'));
  }
}

export const meta = {
  name:          'deletar',
  aliases:       ['del', 'deletar', 'apagar', 'delete', 'rmsg'],
  description:   'Apaga mensagens do bot ou (moderadores+) de qualquer membro.',
  requiredLevel: 'user' as const,
  usage:         'Responda uma mensagem com !del',
  category:      'moderation',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
