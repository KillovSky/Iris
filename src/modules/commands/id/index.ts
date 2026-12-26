// Mostra o JID (identificador interno do WhatsApp) do usuário, grupo ou mencionado.
//
// Uso:
//   !id              → seu JID + JID do grupo atual
//   !id @user        → JID do usuário mencionado
//   !id grupo        → JID e informações do grupo
//   !id bot          → JID do bot
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid } from '../../../utils/jid.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, i18n } = ctx;
  const chatId  = message.chat.id;
  const selfId  = message.sender.id;
  const isGroup = message.chat.isGroup;
  const botId   = ctx.session.botId ?? 'Desconhecido';
  const sub     = argl[0]?.toLowerCase() ?? '';

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.id.help'));
    return;
  }

  // Bot ID
  if (sub === 'bot') {
    await session.reply(message, i18n.t('command.id.bot', { bot_id: botId, number: shortJid(botId) }));
    return;
  }

  // Grupo
  if (sub === 'grupo' || sub === 'group') {
    if (!isGroup) {
      await session.reply(message, i18n.t('command.id.group_only'));
      return;
    }
    const members    = ctx.chat.members;
    const admins     = ctx.chat.admins;
    const isBotAdmin = ctx.chat.isBotAdmin;

    await session.reply(message, i18n.t('command.id.group', {
      chat_id: chatId, members: members.length, admins: admins.length,
      is_admin: isBotAdmin ? i18n.t('command.id.yes') : i18n.t('command.id.no'),
    }));
    return;
  }

  // Usuário mencionado
  const mention = (message.mentions ?? [])[0];
  if (mention != null) {
    await session.reply(message, i18n.t('command.id.mentioned', { jid: mention, number: shortJid(mention) }));
    return;
  }

  // Próprio usuário + grupo
  const groupPart = isGroup ? i18n.t('command.id.group_part', { chat_id: chatId }) : '';

  await session.reply(message, i18n.t('command.id.self', {
    self_id: selfId, number: shortJid(selfId), group_part: groupPart, bot_id: botId,
  }));
}

export const meta = {
  name:        'Id',
  aliases:     ['id','jid','myjid','meuJid','quemeu','whoami'],
  description: 'Mostra JIDs (identificadores internos) para configuração do bot.',
  usage:       '!id | !id @user | !id grupo | !id bot',
  requiredLevel: 'user' as const,
  category:    'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
