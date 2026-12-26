// `!naoperturbe` - modo "não perturbe" agendado por horário.
//
// Uso:
//   !naoperturbe ativar 22 8      → silencia das 22h às 8h (cruza a meia-noite)
//   !naoperturbe desativar
//   !naoperturbe status
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? 'status').toLowerCase();

  if (sub === 'status' || sub === '') {
    const meta = await sql.groups.getMeta(chatId);
    if (meta.quietHours?.enabled !== true) {
      await session.reply(message, i18n.t('command.naoperturbe.disabled_status'));
      return;
    }
    await session.reply(message, i18n.t('command.naoperturbe.enabled_status', {
      start: String(meta.quietHours.startHour).padStart(2, '0'),
      end:   String(meta.quietHours.endHour).padStart(2, '0'),
    }));
    return;
  }

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.naoperturbe.help'));
    return;
  }

  const isMod = await perms.hasLevel(sender.id, 'moderator');
  if (!isMod) {
    await session.reply(message, i18n.t('permissions.no_access'));
    return;
  }

  if (sub === 'desativar' || sub === 'off' || sub === 'disable') {
    await sql.groups.upsert(chatId);
    await sql.groups.setMeta(chatId, 'default', { quietHours: { enabled: false, startHour: 0, endHour: 0 } });
    await session.reply(message, i18n.t('command.naoperturbe.disabled'));
    return;
  }

  if (sub === 'ativar' || sub === 'on' || sub === 'enable') {
    const start = Number(args[1]);
    const end   = Number(args[2]);

    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > 23 || end < 0 || end > 23) {
      await session.reply(message, usageTip('!naoperturbe ativar <horaInicio> <horaFim>', 'Ex: !naoperturbe ativar 22 8 (das 22h às 8h)'));
      return;
    }

    await sql.groups.upsert(chatId);
    await sql.groups.setMeta(chatId, 'default', { quietHours: { enabled: true, startHour: start, endHour: end } });
    await session.reply(message, i18n.t('command.naoperturbe.enabled', {
      start: String(start).padStart(2, '0'), end: String(end).padStart(2, '0'),
    }));
    return;
  }

  await session.reply(message, i18n.t('command.naoperturbe.help'));
}

export const meta = {
  name:          'naoperturbe',
  aliases:       ['naoperturbe', 'dnd', 'silencioautomatico'],
  description:   'Silencia mensagens automáticas da Íris (não os comandos) numa janela de horário.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!naoperturbe ativar <inicio> <fim> | desativar | status',
  category:      'moderation',
} as const;

export default { handler, meta };
export { handler };
