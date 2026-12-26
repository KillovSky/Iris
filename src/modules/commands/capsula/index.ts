// `!capsula` - mensagem selada até uma data futura.
//
// Uso:
//   !capsula criar "mensagem" <data>   → sela uma cápsula
//   !capsula ver                        → lista cápsulas já reveladas + quanto falta pras seladas
import { randomUUID }          from 'node:crypto';
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { parseFutureDate }     from '../../../utils/future-date.js';
import { formatTime }          from '../../../utils/numbers.js';
import { shortJid }            from '../../../utils/jid.js';

const MAX_CAPSULES_PER_GROUP = 30;
const MAX_MESSAGE_LENGTH     = 500;

function splitMessageAndDate(rest: string): { text: string; dateRaw: string } | null {
  const match = /^"([^"]+)"\s+(.+)$/.exec(rest.trim());
  if (match == null) return null;
  return { text: match[1] ?? '', dateRaw: match[2] ?? '' };
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? 'ver').toLowerCase();

  if (sub === 'ver' || sub === 'show' || sub === '') {
    const meta = await sql.groups.getMeta(chatId);
    const capsules = meta.timeCapsules ?? [];

    if (capsules.length === 0) {
      await session.reply(message, i18n.t('command.capsula.empty'));
      return;
    }

    // Revela na hora quaisquer cápsulas cuja data já passou - persistindo o
    // estado "revealed" pra não precisar recalcular a cada consulta.
    const now = Date.now();
    let changed = false;
    const lines: string[] = [];

    for (const c of capsules) {
      if (c.revealAt <= now) {
        if (!c.revealed) { c.revealed = true; changed = true; }
        lines.push(i18n.t('command.capsula.revealed_line', {
          author: shortJid(c.author), text: c.message,
          date: new Date(c.createdAt).toLocaleDateString('pt-BR'),
        }));
      } else {
        lines.push(i18n.t('command.capsula.sealed_line', {
          remaining: formatTime(c.revealAt - now).overall,
        }));
      }
    }

    if (changed) await sql.groups.setMeta(chatId, 'default', { timeCapsules: capsules });

    await session.reply(message, i18n.t('command.capsula.list', { list: lines.join('\n') }));
    return;
  }

  if (sub === 'criar' || sub === 'create' || sub === 'set') {
    const rest   = args.slice(1).join(' ');
    const parsed = splitMessageAndDate(rest);

    if (parsed == null) {
      await session.reply(message, usageTip(
        '!capsula criar "mensagem" <data>',
        'Ex: !capsula criar "Feliz 2027!" 2027-01-01',
      ));
      return;
    }

    if (parsed.text.trim() === '' || parsed.text.length > MAX_MESSAGE_LENGTH) {
      await session.reply(message, i18n.t('command.capsula.invalid_message', { max: String(MAX_MESSAGE_LENGTH) }));
      return;
    }

    const future = parseFutureDate(parsed.dateRaw);
    if (future == null) {
      await session.reply(message, i18n.t('command.capsula.invalid_date'));
      return;
    }

    await sql.groups.upsert(chatId);
    const meta = await sql.groups.getMeta(chatId);
    const capsules = meta.timeCapsules ?? [];

    if (capsules.length >= MAX_CAPSULES_PER_GROUP) {
      await session.reply(message, i18n.t('command.capsula.full', { max: String(MAX_CAPSULES_PER_GROUP) }));
      return;
    }

    capsules.push({
      id: randomUUID().slice(0, 8), author: sender.id, message: parsed.text,
      createdAt: Date.now(), revealAt: future.timestamp, revealed: false,
    });
    await sql.groups.setMeta(chatId, 'default', { timeCapsules: capsules });

    await session.reply(message, i18n.t('command.capsula.created', {
      time: formatTime(future.timestamp - Date.now()).overall,
    }));
    return;
  }

  await session.reply(message, i18n.t('command.capsula.help', {
    max: String(MAX_MESSAGE_LENGTH), limit: String(MAX_CAPSULES_PER_GROUP),
  }));
}

export const meta = {
  name:          'capsula',
  aliases:       ['capsula', 'cápsula', 'timecapsule'],
  description:   'Sela uma mensagem até uma data futura — revelada ao consultar !capsula ver depois do prazo.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!capsula criar "mensagem" <data> | ver',
  category:      'social',
} as const;

export default { handler, meta };
export { handler };
