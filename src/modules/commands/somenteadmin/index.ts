// `!somenteadmin` - modo "só admin fala" temporário.
//
// Uso:
//   !somenteadmin ativar [minutos]   → ativa (e opcionalmente agenda desativar sozinho)
//   !somenteadmin desativar          → libera todo mundo pra falar de novo
//   !somenteadmin status
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

const MAX_MINUTES = 24 * 60; // teto de segurança: no máx. 24h de auto-reversão

// Timer em memória: se o bot reiniciar, o modo fica ativo até `!somenteadmin desativar`.
const pendingReverts = new Map<string, ReturnType<typeof setTimeout>>();

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, groups, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? 'status').toLowerCase();

  if (sub === 'status') {
    try {
      const meta = await groups.getGroupMetadata(chatId);
      await session.reply(message, i18n.t(meta.announce === true ? 'command.somenteadmin.status_on' : 'command.somenteadmin.status_off'));
    } catch {
      await session.reply(message, i18n.t('command.somenteadmin.status_unknown'));
    }
    return;
  }

  const isMod = await perms.hasLevel(sender.id, 'moderator');
  if (!isMod) {
    await session.reply(message, i18n.t('permissions.no_access'));
    return;
  }

  if (sub === 'desativar' || sub === 'off' || sub === 'disable') {
    const pending = pendingReverts.get(chatId);
    if (pending != null) { clearTimeout(pending); pendingReverts.delete(chatId); }

    try {
      await groups.updateGroupSetting(chatId, 'not_announcement');
      await session.reply(message, i18n.t('command.somenteadmin.disabled'));
    } catch {
      await session.reply(message, i18n.t('command.somenteadmin.error'));
    }
    return;
  }

  if (sub === 'ativar' || sub === 'on' || sub === 'enable') {
    const minutesArg = args[1];
    const minutes = minutesArg != null ? Number(minutesArg) : null;

    if (minutesArg != null && (!Number.isFinite(minutes) || (minutes as number) <= 0 || (minutes as number) > MAX_MINUTES)) {
      await session.reply(message, usageTip(
        '!somenteadmin ativar [minutos]',
        `Ex: !somenteadmin ativar  |  !somenteadmin ativar 30 (volta ao normal sozinho em 30 min, máx ${MAX_MINUTES})`,
      ));
      return;
    }

    try {
      await groups.updateGroupSetting(chatId, 'announcement');
    } catch {
      await session.reply(message, i18n.t('command.somenteadmin.error'));
      return;
    }

    const existingTimer = pendingReverts.get(chatId);
    if (existingTimer != null) clearTimeout(existingTimer);

    if (minutes != null) {
      const timer = setTimeout(() => {
        pendingReverts.delete(chatId);
        void groups.updateGroupSetting(chatId, 'not_announcement').then(() =>
          session.sendText(chatId, i18n.t('command.somenteadmin.auto_reverted')),
        ).catch(() => { /* grupo pode ter mudado de estado manualmente nesse meio-tempo */ });
      }, minutes * 60_000);
      pendingReverts.set(chatId, timer);

      await session.reply(message, i18n.t('command.somenteadmin.enabled_timed', { minutes: String(minutes) }));
    } else {
      await session.reply(message, i18n.t('command.somenteadmin.enabled'));
    }
    return;
  }

  await session.reply(message, i18n.t('command.somenteadmin.help'));
}

export const meta = {
  name:          'somenteadmin',
  aliases:       ['somenteadmin', 'onlyadmin', 'modoanuncio'],
  description:   'Ativa o modo nativo "só admin fala" do WhatsApp, com opção de reverter automaticamente.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!somenteadmin ativar [minutos] | desativar | status',
  category:      'moderation',
} as const;

export default { handler, meta };
export { handler };
