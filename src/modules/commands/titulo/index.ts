// `!titulo <texto>` - título customizável no perfil.
//
// Uso:
//   !titulo <texto>     → compra/troca por COST coins
//   !titulo remover     → remove o título atual (de graça)
//   !titulo             → mostra o preço e o título atual
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

const COST       = 500;
const MAX_LENGTH = 30;

async function handler(ctx: CommandContext): Promise<void> {
  const { message, arg, session, sql, i18n, sender } = ctx;
  const input = arg.trim();

  if (ctx.argl.includes('--help')) {
    await session.reply(message, i18n.t('command.titulo.help', { cost: String(COST), max: String(MAX_LENGTH) }));
    return;
  }

  if (input === '') {
    const meta = await sql.users.getMeta(sender.id);
    await session.reply(message, i18n.t('command.titulo.info', {
      current: meta.title ?? '—', cost: String(COST), max: String(MAX_LENGTH),
    }));
    return;
  }

  if (input.toLowerCase() === 'remover' || input.toLowerCase() === 'remove') {
    await sql.users.deleteMetaKey(sender.id, 'default', 'title');
    await session.reply(message, i18n.t('command.titulo.removed'));
    return;
  }

  if (input.length > MAX_LENGTH) {
    await session.reply(message, usageTip('!titulo <texto>', `Máximo de ${MAX_LENGTH} caracteres.`));
    return;
  }

  const user = await sql.users.findById(sender.id, 'default');
  if (user == null || user.coins < COST) {
    await session.reply(message, i18n.t('command.titulo.not_enough_coins', { cost: String(COST), have: String(user?.coins ?? 0) }));
    return;
  }

  await sql.users.addCoins(sender.id, 'default', -(COST));
  await sql.users.updateMeta(sender.id, 'default', { title: input });

  await session.reply(message, i18n.t('command.titulo.set', { title: input, cost: String(COST) }));
}

export const meta = {
  name:          'titulo',
  aliases:       ['titulo', 'título', 'settitle'],
  description:   'Compra/define um título customizado exibido no !perfil.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!titulo <texto> | remover',
  category:      'economy',
} as const;

export default { handler, meta };
export { handler };
