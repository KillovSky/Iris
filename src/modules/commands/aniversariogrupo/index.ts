// `!aniversariogrupo` - data de fundação do grupo, celebrada anualmente.
//
// Uso:
//   !aniversariogrupo definir DD/MM     → registra a data (mod+)
//   !aniversariogrupo ver                → mostra a data e quantos dias faltam
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

function daysUntilNextOccurrence(day: number, month: number): number {
  const now = new Date();
  let next = new Date(now.getFullYear(), month - 1, day);
  if (next.getTime() < now.setHours(0, 0, 0, 0)) {
    next = new Date(now.getFullYear() + 1, month - 1, day);
  }
  return Math.ceil((next.getTime() - Date.now()) / 86_400_000);
}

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
    if (meta.groupBirthday == null) {
      await session.reply(message, i18n.t('command.aniversariogrupo.empty'));
      return;
    }
    const { day, month } = meta.groupBirthday;
    const days = daysUntilNextOccurrence(day, month);
    await session.reply(message, i18n.t(days === 0 ? 'command.aniversariogrupo.today' : 'command.aniversariogrupo.current', {
      date: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`,
      days: String(days),
    }));
    return;
  }

  if (sub === 'definir' || sub === 'set') {
    const isMod = await perms.hasLevel(sender.id, 'moderator');
    if (!isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }

    const match = /^(\d{1,2})\/(\d{1,2})$/.exec(args[1] ?? '');
    if (match == null) {
      await session.reply(message, usageTip('!aniversariogrupo definir DD/MM', 'Ex: !aniversariogrupo definir 15/08'));
      return;
    }

    const day = Number(match[1]);
    const month = Number(match[2]);
    if (day < 1 || day > 31 || month < 1 || month > 12) {
      await session.reply(message, i18n.t('command.aniversariogrupo.invalid'));
      return;
    }

    await sql.groups.upsert(chatId);
    await sql.groups.setMeta(chatId, 'default', { groupBirthday: { day, month, setBy: sender.id } });
    await session.reply(message, i18n.t('command.aniversariogrupo.set', {
      date: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`,
    }));
    return;
  }

  await session.reply(message, i18n.t('command.aniversariogrupo.help'));
}

export const meta = {
  name:          'aniversariogrupo',
  aliases:       ['aniversariogrupo', 'grupobday', 'fundacao'],
  description:   'Registra e consulta a data de fundação/aniversário do grupo.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!aniversariogrupo definir DD/MM | ver',
  category:      'social',
} as const;

export default { handler, meta };
export { handler };
