// Envio de feedback / sugestão / bug-report ao dono do bot.
//
// Uso:
//   !feedback Sugiro adicionar suporte a figurinhas animadas
//   !feedback bug o comando !clima não funciona
//   !sugestao Poderia ter ranking global?
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid } from '../../../utils/jid.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, i18n } = ctx;
  const selfId  = message.sender.id;
  const chatId  = message.chat.id;

  if (argl.length === 0 || argl.includes('--help')) {
    await session.reply(message, i18n.t('command.feedback.help'));
    return;
  }

  const text = argl.join(' ').trim();
  if (text.length < 5) {
    await session.reply(message, i18n.t('command.feedback.too_short'));
    return;
  }
  if (text.length > 1_000) {
    await session.reply(message, i18n.t('command.feedback.too_long'));
    return;
  }

  // Obtém o JID do owner via perms
  const ownerJid = process.env['IRIS_OWNER'] ?? process.env['OWNER_JID'] ?? '';
  if (ownerJid === "") {
    await session.reply(message, i18n.t('command.feedback.no_owner'));
    return;
  }

  const isGroup = message.chat.isGroup;
  const from    = isGroup ? i18n.t('command.feedback.from_group', { id: chatId }) : i18n.t('command.feedback.from_private');
  const sender  = message.sender.displayName ?? shortJid(selfId);

  const forwardMsg = i18n.t('command.feedback.forward_header', {
    sender, user: shortJid(selfId), local: from,
    time: new Date().toLocaleString('pt-BR'), text,
  });

  try {
    await session.sendText(ownerJid, forwardMsg, {});
    await session.reply(message, i18n.t('command.feedback.sent', { user: shortJid(selfId) }));
  } catch {
    await session.reply(message, i18n.t('command.feedback.error'));
  }
}

export const meta = {
  name:        'Feedback',
  aliases:     ['feedback', 'sugestao', 'sugestão', 'bug', 'report', 'contato'],
  description: 'Envia feedback, sugestão ou bug-report ao dono do bot.',
  usage:       '!feedback <mensagem>',
  requiredLevel: 'user' as const,
  category:    'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
