// `!confissao <texto>` - posta anonimamente no grupo.
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { shortJid }            from '../../../utils/jid.js';

const DAILY_LIMIT = 10;
const MAX_LENGTH  = 500;
const LOG_MAX     = 200; // teto de segurança pro histórico interno

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, arg, session, sql, i18n, perms, sender, argl } = ctx;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.confissao.help', { max: String(MAX_LENGTH), limit: String(DAILY_LIMIT) }));
    return;
  }

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;

  if ((args[0] ?? '').toLowerCase() === 'log') {
    const isOwner = await perms.hasLevel(sender.id, 'owner');
    if (!isOwner) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    const meta = await sql.groups.getMeta(chatId);
    const log  = meta.confessionLog ?? [];
    if (log.length === 0) {
      await session.reply(message, i18n.t('command.confissao.log_empty'));
      return;
    }
    const lines = log.slice(-20).map((e) =>
      `[${new Date(e.at).toLocaleString('pt-BR')}] @${shortJid(e.author)}: ${e.text}`);
    await session.reply(message, i18n.t('command.confissao.log', { list: lines.join('\n') }));
    return;
  }

  const text = arg.trim();
  if (text === '') {
    await session.reply(message, usageTip('!confissao <texto>', 'Ex: !confissao Eu nunca gostei do café que fazem aqui 😅'));
    return;
  }
  if (text.length > MAX_LENGTH) {
    await session.reply(message, i18n.t('command.confissao.too_long', { max: String(MAX_LENGTH) }));
    return;
  }

  await sql.groups.upsert(chatId);
  const meta      = await sql.groups.getMeta(chatId);
  const todayKey  = today();
  const countToday = meta.confessionRate?.date === todayKey ? meta.confessionRate.count : 0;

  if (countToday >= DAILY_LIMIT) {
    await session.reply(message, i18n.t('command.confissao.limit_reached', { limit: String(DAILY_LIMIT) }));
    return;
  }

  const log = [...(meta.confessionLog ?? []), { author: sender.id, text, at: Date.now() }];
  if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);

  await sql.groups.setMeta(chatId, 'default', {
    confessionRate: { date: todayKey, count: countToday + 1 },
    confessionLog:  log,
  });

  // Envio sem qualquer menção/identificação do remetente.
  await session.sendText(chatId, i18n.t('command.confissao.posted', { text }));
}

export const meta = {
  name:          'confissao',
  aliases:       ['confissao', 'confissão', 'confession'],
  description:   'Posta uma confissão anônima no grupo (com limite diário anti-flood).',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!confissao <texto> | log (owner)',
  category:      'social',
} as const;

export default { handler, meta };
export { handler };
