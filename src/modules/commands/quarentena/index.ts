// `!quarentena` - configura a quarentena de novos membros.
//
// Uso:
//   !quarentena ativar <minutos>   → ex: 30 = novos membros ficam 30min sem mandar mídia/link
//   !quarentena desativar
//   !quarentena status
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

const MAX_MINUTES = 24 * 60;

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? 'status').toLowerCase();

  if (sub === 'status') {
    const meta = await sql.groups.getMeta(chatId);
    if (meta.quarantine?.enabled !== true) {
      await session.reply(message, i18n.t('command.quarentena.status_off'));
      return;
    }
    const activeCount = Object.values(meta.quarantine.active ?? {}).filter((exp) => exp > Date.now()).length;
    await session.reply(message, i18n.t('command.quarentena.status_on', {
      minutes: String(meta.quarantine.minutes), active: String(activeCount),
    }));
    return;
  }

  const isMod = await perms.hasLevel(sender.id, 'moderator');
  if (!isMod) {
    await session.reply(message, i18n.t('permissions.no_access'));
    return;
  }

  if (sub === 'desativar' || sub === 'off' || sub === 'disable') {
    await sql.groups.upsert(chatId);
    await sql.groups.setMeta(chatId, 'default', { quarantine: { enabled: false, minutes: 0, active: {} } });
    await session.reply(message, i18n.t('command.quarentena.disabled'));
    return;
  }

  if (sub === 'ativar' || sub === 'on' || sub === 'enable') {
    const minutes = Number(args[1]);
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > MAX_MINUTES) {
      await session.reply(message, usageTip('!quarentena ativar <minutos>', `Ex: !quarentena ativar 30 (máx ${MAX_MINUTES})`));
      return;
    }

    await sql.groups.upsert(chatId);
    const meta = await sql.groups.getMeta(chatId);
    await sql.groups.setMeta(chatId, 'default', {
      quarantine: { enabled: true, minutes, active: meta.quarantine?.active ?? {} },
    });
    await session.reply(message, i18n.t('command.quarentena.enabled', { minutes: String(minutes) }));
    return;
  }

  await session.reply(message, i18n.t('command.quarentena.help'));
}

export const meta = {
  name:          'quarentena',
  aliases:       ['quarentena', 'quarantine'],
  description:   'Membros novos ficam sem enviar mídia/link por N minutos após entrar.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!quarentena ativar <minutos> | desativar | status',
  category:      'moderation',
} as const;

export default { handler, meta };
export { handler };
