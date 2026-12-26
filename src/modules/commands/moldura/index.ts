// `!moldura <emoji>` - moldura customizável no perfil.
//
// Uso:
//   !moldura <emoji>    → compra/troca por COST coins (precisa ser 1-4 chars)
//   !moldura remover    → remove a moldura atual (de graça)
//   !moldura            → mostra o preço e a moldura atual
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

const COST      = 400;
const MAX_CHARS = 4; // emoji podem ter múltiplos code points (ex: 🔥 = 2 UTF-16 units)

async function handler(ctx: CommandContext): Promise<void> {
  const { message, arg, session, sql, i18n, sender } = ctx;
  const input = arg.trim();

  if (ctx.argl.includes('--help')) {
    await session.reply(message, i18n.t('command.moldura.help', { cost: String(COST) }));
    return;
  }

  if (input === '') {
    const meta = await sql.users.getMeta(sender.id);
    await session.reply(message, i18n.t('command.moldura.info', {
      current: meta.frame ?? '—', cost: String(COST),
    }));
    return;
  }

  if (input.toLowerCase() === 'remover' || input.toLowerCase() === 'remove') {
    await sql.users.deleteMetaKey(sender.id, 'default', 'frame');
    await session.reply(message, i18n.t('command.moldura.removed'));
    return;
  }

  if (input.length > MAX_CHARS || /[a-zA-Z0-9]/.test(input)) {
    await session.reply(message, usageTip('!moldura <emoji>', 'Ex: !moldura 🔥 (só emoji, sem letras/números)'));
    return;
  }

  const user = await sql.users.findById(sender.id, 'default');
  if (user == null || user.coins < COST) {
    await session.reply(message, i18n.t('command.moldura.not_enough_coins', { cost: String(COST), have: String(user?.coins ?? 0) }));
    return;
  }

  await sql.users.addCoins(sender.id, 'default', -(COST));
  await sql.users.updateMeta(sender.id, 'default', { frame: input });

  await session.reply(message, i18n.t('command.moldura.set', { frame: input, cost: String(COST) }));
}

export const meta = {
  name:          'moldura',
  aliases:       ['moldura', 'setframe'],
  description:   'Compra/define uma moldura de emoji exibida ao redor do nome no !perfil.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!moldura <emoji> | remover',
  category:      'economy',
} as const;

export default { handler, meta };
export { handler };
