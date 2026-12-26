// `!backup` - backup e restauração de configurações do grupo.
//
// Uso:
//   !backup exportar             → gera um bloco de código com as configs
//   !backup restaurar <bloco>    → aplica as configs de um backup gerado antes
import type { CommandContext } from '../contracts.js';
import type { GroupMeta }      from '../../../plugins/sql/repositories.js';
import { usageTip }            from '../../../utils/smart-input.js';

const BACKUP_VERSION = 1;

interface BackupPayload {
  v: number;
  settings: {
    antilink: number; welcome: number; farewell: number; antispam: number;
    muteall: number; leveling: number; antifake: number; nsfw: number; autolink: number;
    lang: string; prefix: string;
  };
  meta: {
    mural?: GroupMeta['mural'] | undefined;
    quietHours?: GroupMeta['quietHours'] | undefined;
    quarantine?: GroupMeta['quarantine'] | undefined;
    groupBirthday?: GroupMeta['groupBirthday'] | undefined;
  };
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.backup.help'));
    return;
  }

  const isMod = await perms.hasLevel(sender.id, 'moderator');
  if (!isMod) {
    await session.reply(message, i18n.t('permissions.no_access'));
    return;
  }

  if (sub === 'exportar' || sub === 'export') {
    const group = await sql.groups.findById(chatId);
    const meta  = await sql.groups.getMeta(chatId);

    if (group == null) {
      await session.reply(message, i18n.t('command.backup.group_not_found'));
      return;
    }

    const payload: BackupPayload = {
      v: BACKUP_VERSION,
      settings: {
        antilink: group.antilink, welcome: group.welcome, farewell: group.farewell,
        antispam: group.antispam, muteall: group.muteall, leveling: group.leveling,
        antifake: group.antifake, nsfw: group.nsfw, autolink: group.autolink,
        lang: group.lang, prefix: group.prefix,
      },
      meta: {
        mural: meta.mural, quietHours: meta.quietHours,
        quarantine: meta.quarantine, groupBirthday: meta.groupBirthday,
      },
    };

    await session.reply(message, i18n.t('command.backup.exported', {
      json: JSON.stringify(payload),
    }));
    return;
  }

  if (sub === 'restaurar' || sub === 'restore') {
    const raw = args.slice(1).join(' ').trim();
    if (raw === '') {
      await session.reply(message, usageTip('!backup restaurar <bloco json>', 'Cole exatamente o bloco gerado por !backup exportar.'));
      return;
    }

    let payload: BackupPayload;
    try {
      payload = JSON.parse(raw) as BackupPayload;
      if (payload.v !== BACKUP_VERSION || typeof payload.settings !== 'object') throw new Error('formato inválido');
    } catch {
      await session.reply(message, i18n.t('command.backup.invalid'));
      return;
    }

    await sql.groups.upsert(chatId);
    await sql.groups.update(chatId, 'default', payload.settings);

    const cleanMeta: Partial<GroupMeta> = {};
    if (payload.meta.mural !== undefined) cleanMeta.mural = payload.meta.mural;
    if (payload.meta.quietHours !== undefined) cleanMeta.quietHours = payload.meta.quietHours;
    if (payload.meta.quarantine !== undefined) cleanMeta.quarantine = payload.meta.quarantine;
    if (payload.meta.groupBirthday !== undefined) cleanMeta.groupBirthday = payload.meta.groupBirthday;
    await sql.groups.setMeta(chatId, 'default', cleanMeta);

    await session.reply(message, i18n.t('command.backup.restored'));
    return;
  }

  await session.reply(message, i18n.t('command.backup.help'));
}

export const meta = {
  name:          'backup',
  aliases:       ['backup', 'backupgrupo'],
  description:   'Exporta/restaura as configurações do grupo (não inclui conteúdo gerado por membros).',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!backup exportar | restaurar <bloco>',
  category:      'moderation',
} as const;

export default { handler, meta };
export { handler };
