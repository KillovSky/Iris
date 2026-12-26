// `!modosimples` - modo texto simplificado, preferência pessoal.
//
// Uso:
//   !modosimples ativar
//   !modosimples desativar
//   !modosimples status
import type { CommandContext } from '../contracts.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, sender } = ctx;
  const sub = (args[0] ?? 'status').toLowerCase();

  if (sub === 'status' || sub === '') {
    const meta = await sql.users.getMeta(sender.id);
    await session.reply(message, i18n.t(meta.simpleMode === true ? 'command.modosimples.status_on' : 'command.modosimples.status_off'));
    return;
  }

  if (sub === 'ativar' || sub === 'on' || sub === 'enable') {
    await sql.users.updateMeta(sender.id, 'default', { simpleMode: true });
    await session.reply(message, i18n.t('command.modosimples.enabled'));
    return;
  }

  if (sub === 'desativar' || sub === 'off' || sub === 'disable') {
    await sql.users.updateMeta(sender.id, 'default', { simpleMode: false });
    await session.reply(message, i18n.t('command.modosimples.disabled'));
    return;
  }

  await session.reply(message, i18n.t('command.modosimples.help'));
}

export const meta = {
  name:          'modosimples',
  aliases:       ['modosimples', 'simplemode', 'textosimples'],
  description:   'Ativa respostas mais curtas e diretas, sem emoji/negrito (preferência pessoal).',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!modosimples ativar | desativar | status',
  category:      'utility',
} as const;

export default { handler, meta };
export { handler };
