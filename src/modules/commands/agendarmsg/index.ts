// `!agendarmsg` - mensagens automáticas recorrentes.
//
// Uso:
//   !agendarmsg add <horas> <mensagem>   → cria uma recorrência (mod+)
//   !agendarmsg listar                    → mostra as recorrências ativas
//   !agendarmsg remover <numero>          → remove pelo número mostrado em "listar" (mod+)
import { randomUUID }          from 'node:crypto';
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

const MIN_HOURS = 1;
const MAX_HOURS = 24 * 14; // no máx. a cada 2 semanas
const MAX_MESSAGES_PER_GROUP = 10;
const MAX_LENGTH = 500;

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? 'listar').toLowerCase();

  if (sub === 'listar' || sub === 'list' || sub === '') {
    const meta = await sql.groups.getMeta(chatId);
    const msgs = meta.recurringMessages ?? [];
    const alertsOn = meta.autopilot?.alerts === true;

    if (msgs.length === 0) {
      await session.reply(message, i18n.t('command.agendarmsg.empty'));
      return;
    }

    const lines = msgs.map((m, idx) => `${idx + 1}. a cada ${Math.round(m.intervalMs / 3_600_000)}h — "${m.text}"`);
    await session.reply(message, i18n.t(alertsOn ? 'command.agendarmsg.list' : 'command.agendarmsg.list_but_disabled', {
      list: lines.join('\n'),
    }));
    return;
  }

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.agendarmsg.help', {
      min: String(MIN_HOURS), max: String(MAX_HOURS), limit: String(MAX_MESSAGES_PER_GROUP),
    }));
    return;
  }

  const isMod = await perms.hasLevel(sender.id, 'moderator');
  if (!isMod) {
    await session.reply(message, i18n.t('permissions.no_access'));
    return;
  }

  if (sub === 'add' || sub === 'criar') {
    const hours = Number(args[1]);
    const text  = args.slice(2).join(' ').trim();

    if (!Number.isFinite(hours) || hours < MIN_HOURS || hours > MAX_HOURS || text === '') {
      await session.reply(message, usageTip(
        '!agendarmsg add <horas> <mensagem>',
        `Ex: !agendarmsg add 24 Não esqueçam da reunião semanal! (entre ${MIN_HOURS} e ${MAX_HOURS} horas)`,
      ));
      return;
    }
    if (text.length > MAX_LENGTH) {
      await session.reply(message, i18n.t('command.agendarmsg.too_long', { max: String(MAX_LENGTH) }));
      return;
    }

    await sql.groups.upsert(chatId);
    const meta = await sql.groups.getMeta(chatId);
    const msgs = meta.recurringMessages ?? [];

    if (msgs.length >= MAX_MESSAGES_PER_GROUP) {
      await session.reply(message, i18n.t('command.agendarmsg.full', { max: String(MAX_MESSAGES_PER_GROUP) }));
      return;
    }

    msgs.push({ id: randomUUID().slice(0, 8), text, intervalMs: hours * 3_600_000, createdBy: sender.id });
    await sql.groups.setMeta(chatId, 'default', { recurringMessages: msgs });

    const alertsOn = meta.autopilot?.alerts === true;
    await session.reply(message, i18n.t(alertsOn ? 'command.agendarmsg.added' : 'command.agendarmsg.added_needs_optin', {
      hours: String(hours),
    }));
    return;
  }

  if (sub === 'remover' || sub === 'remove' || sub === 'rm') {
    const index = Number(args[1]) - 1;
    const meta  = await sql.groups.getMeta(chatId);
    const msgs  = meta.recurringMessages ?? [];

    if (!Number.isInteger(index) || index < 0 || index >= msgs.length) {
      await session.reply(message, usageTip('!agendarmsg remover <numero>', 'Veja os números com !agendarmsg listar'));
      return;
    }

    msgs.splice(index, 1);
    await sql.groups.setMeta(chatId, 'default', { recurringMessages: msgs });
    await session.reply(message, i18n.t('command.agendarmsg.removed'));
    return;
  }

  await session.reply(message, i18n.t('command.agendarmsg.help'));
}

export const meta = {
  name:          'agendarmsg',
  aliases:       ['agendarmsg', 'mensagemrecorrente', 'lembreterecorrente'],
  description:   'Cria mensagens automáticas que se repetem num intervalo fixo (exige !autopilot ativar alertas).',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!agendarmsg add <horas> <mensagem> | listar | remover <n>',
  category:      'moderation',
} as const;

export default { handler, meta };
export { handler };
