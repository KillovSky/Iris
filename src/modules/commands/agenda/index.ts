// `!agenda` - calendário de eventos compartilhado do grupo.
//
// Uso:
//   !agenda add "Reunião" 2026-08-10 19:00   → adiciona um evento (mod+)
//   !agenda ver                               → lista os próximos eventos
//   !agenda remover <numero>                  → remove pelo número mostrado em "ver" (mod+)
import { randomUUID }          from 'node:crypto';
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { parseFutureDate }     from '../../../utils/future-date.js';
import { formatTime }          from '../../../utils/numbers.js';
import { shortJid }            from '../../../utils/jid.js';

const MAX_EVENTS = 40;

function splitTitleAndDate(rest: string): { title: string; dateRaw: string } | null {
  const match = /^"([^"]+)"\s+(.+)$/.exec(rest.trim());
  if (match == null) return null;
  return { title: match[1] ?? '', dateRaw: match[2] ?? '' };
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
    const events = (meta.agenda ?? []).filter((e) => e.at > Date.now()).sort((a, b) => a.at - b.at);

    // Poda eventos vencidos direto no banco (housekeeping barato, só quando alguém consulta).
    if ((meta.agenda?.length ?? 0) !== events.length) {
      await sql.groups.setMeta(chatId, 'default', { agenda: events });
    }

    if (events.length === 0) {
      await session.reply(message, i18n.t('command.agenda.empty'));
      return;
    }

    const lines = events.map((e, idx) =>
      `${idx + 1}. *${e.title}* — ${new Date(e.at).toLocaleString('pt-BR')} _(em ${formatTime(e.at - Date.now()).overall})_ · por @${shortJid(e.createdBy)}`);

    await session.reply(message, i18n.t('command.agenda.list', { list: lines.join('\n') }));
    return;
  }

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.agenda.help', { max: String(MAX_EVENTS) }));
    return;
  }

  const isMod = await perms.hasLevel(sender.id, 'moderator');
  if (!isMod) {
    await session.reply(message, i18n.t('permissions.no_access'));
    return;
  }

  if (sub === 'add' || sub === 'adicionar' || sub === 'criar') {
    const rest   = args.slice(1).join(' ');
    const parsed = splitTitleAndDate(rest);

    if (parsed == null) {
      await session.reply(message, usageTip(
        '!agenda add "Evento" <data>',
        'Ex: !agenda add "Reunião" 2026-08-10 19:00',
      ));
      return;
    }
    if (parsed.title.trim() === '' || parsed.title.length > 150) {
      await session.reply(message, i18n.t('command.agenda.invalid_title'));
      return;
    }

    const future = parseFutureDate(parsed.dateRaw);
    if (future == null) {
      await session.reply(message, i18n.t('command.agenda.invalid_date'));
      return;
    }

    await sql.groups.upsert(chatId);
    const meta   = await sql.groups.getMeta(chatId);
    const events = meta.agenda ?? [];

    if (events.length >= MAX_EVENTS) {
      await session.reply(message, i18n.t('command.agenda.full', { max: String(MAX_EVENTS) }));
      return;
    }

    events.push({ id: randomUUID().slice(0, 8), title: parsed.title, at: future.timestamp, createdBy: sender.id });
    await sql.groups.setMeta(chatId, 'default', { agenda: events });

    await session.reply(message, i18n.t('command.agenda.added', {
      title: parsed.title, time: formatTime(future.timestamp - Date.now()).overall,
    }));
    return;
  }

  if (sub === 'remover' || sub === 'remove' || sub === 'rm') {
    const index = Number(args[1]) - 1;
    const meta  = await sql.groups.getMeta(chatId);
    const events = (meta.agenda ?? []).filter((e) => e.at > Date.now()).sort((a, b) => a.at - b.at);

    if (!Number.isInteger(index) || index < 0 || index >= events.length) {
      await session.reply(message, usageTip('!agenda remover <numero>', 'Veja os números com !agenda ver'));
      return;
    }

    const [removed] = events.splice(index, 1);
    await sql.groups.setMeta(chatId, 'default', { agenda: events });
    await session.reply(message, i18n.t('command.agenda.removed', { title: removed?.title ?? '?' }));
    return;
  }

  await session.reply(message, i18n.t('command.agenda.help', { max: String(MAX_EVENTS) }));
}

export const meta = {
  name:          'agenda',
  aliases:       ['agenda', 'calendariogrupo', 'calendario'],
  description:   'Calendário de eventos compartilhado do grupo.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!agenda add "Evento" <data> | ver | remover <n>',
  category:      'social',
} as const;

export default { handler, meta };
export { handler };
