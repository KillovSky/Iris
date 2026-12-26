// `!contagem` - contagem regressiva de evento, visível a qualquer momento.
//
// Uso:
//   !contagem criar "Ano Novo" 2027-01-01        → cria/substitui (mod+)
//   !contagem ver                                 → mostra o tempo restante
//   !contagem cancelar                             → remove (mod+)
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { parseFutureDate }     from '../../../utils/future-date.js';
import { formatTime }          from '../../../utils/numbers.js';

/** Extrai o primeiro trecho entre aspas (rótulo do evento) e o resto como data. */
function splitLabelAndDate(arg: string): { label: string; rest: string } | null {
  const match = /^"([^"]+)"\s+(.+)$/.exec(arg.trim());
  if (match == null) return null;
  return { label: match[1] ?? '', rest: match[2] ?? '' };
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
    if (meta.countdown == null) {
      await session.reply(message, i18n.t('command.contagem.empty'));
      return;
    }

    const remaining = meta.countdown.targetAt - Date.now();
    if (remaining <= 0) {
      await session.reply(message, i18n.t('command.contagem.arrived', { label: meta.countdown.label }));
      return;
    }

    await session.reply(message, i18n.t('command.contagem.current', {
      label: meta.countdown.label,
      time:  formatTime(remaining).overall,
    }));
    return;
  }

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.contagem.help'));
    return;
  }

  const isMod = await perms.hasLevel(sender.id, 'moderator');
  if (!isMod) {
    await session.reply(message, i18n.t('permissions.no_access'));
    return;
  }

  if (sub === 'cancelar' || sub === 'remover' || sub === 'clear') {
    await sql.groups.upsert(chatId);
    await sql.groups.deleteMetaKey(chatId, 'default', 'countdown');
    await session.reply(message, i18n.t('command.contagem.cancelled'));
    return;
  }

  if (sub === 'criar' || sub === 'create' || sub === 'set') {
    const rest    = args.slice(1).join(' ');
    const parsed  = splitLabelAndDate(rest);

    if (parsed == null) {
      await session.reply(message, usageTip(
        '!contagem criar "Evento" <data>',
        'Ex: !contagem criar "Ano Novo" 2027-01-01  |  !contagem criar "Lançamento" 2026-12-25 19:00',
      ));
      return;
    }

    const future = parseFutureDate(parsed.rest);
    if (future == null) {
      await session.reply(message, i18n.t('command.contagem.invalid_date'));
      return;
    }
    if (parsed.label.trim() === '' || parsed.label.length > 100) {
      await session.reply(message, i18n.t('command.contagem.invalid_label'));
      return;
    }

    await sql.groups.upsert(chatId);
    await sql.groups.setMeta(chatId, 'default', {
      countdown: { label: parsed.label, targetAt: future.timestamp, createdBy: sender.id },
    });

    await session.reply(message, i18n.t('command.contagem.created', {
      label: parsed.label,
      time:  formatTime(future.timestamp - Date.now()).overall,
    }));
    return;
  }

  await session.reply(message, i18n.t('command.contagem.help'));
}

export const meta = {
  name:          'contagem',
  aliases:       ['contagem', 'countdown', 'regressiva'],
  description:   'Contagem regressiva fixa do grupo pra um evento futuro.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!contagem criar "Evento" <data> | ver | cancelar',
  category:      'utility',
} as const;

export default { handler, meta };
export { handler };
