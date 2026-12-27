// Busca e envia imagens da web via @killovsky/gimages.
//
//   !img <busca>          → imagem aleatória
//   !img <busca> -sticker → envia como sticker
//   !img <busca> -top     → 1º resultado mais relevante
//   !img <busca> -all     → até 5 imagens
//   !img <busca> -safe    → força safe search
//   !img <busca> -nsfw    → permite adulto (requer !nsfw on no grupo)
import { createRequire }                      from 'node:module';
import https                                  from 'node:https';
import http                                   from 'node:http';
import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue, waitReply }             from '../../../utils/dialogue.js';
import type { IMedia }                        from '../../../plugins/media/index.js';
import { randomFloat } from '../../../utils/numbers.js';

const require = createRequire(import.meta.url);

interface GimagesResult {
  readonly error:   boolean;
  readonly message?: string | boolean;
  readonly search?: { amount: number; error: boolean; message: string };
  readonly images:  Array<{ url: string; width: number; height: number }>;
}

interface Gimages {
  get(p: { query: string; safe?: boolean; showerror?: boolean }): Promise<GimagesResult>;
}

async function isNsfwEnabled(ctx: CommandContext): Promise<boolean> {
  if (!ctx.message.chat.isGroup) return false;
  try {
    const group = await ctx.sql.groups.findById(ctx.message.chat.id, 'default');
    return Boolean(group?.nsfw);
  } catch { return false; }
}

function fetchBuffer(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proto = url.startsWith('https') ? https : http;
    proto.get(url, { timeout: 15_000 }, (res) => {
      if ((res.statusCode ?? 0) >= 400) { reject(new Error(`HTTP ${res.statusCode}`)); return; }
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end',  () => { resolve(Buffer.concat(chunks)); });
      res.on('error', reject);
    }).on('error', reject).on('timeout', () => { reject(new Error('timeout')); });
  });
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger, indexer } = ctx;

  const FLAGS   = ['-sticker', '-top', '-all', '-safe', '-nsfw'];
  const query   = args.filter((a) => !FLAGS.includes(a)).join(' ').trim();
  const isTop     = args.includes('-top');
  const isAll     = args.includes('-all');
  const isSafe    = args.includes('-safe');
  const isNsfw    = args.includes('-nsfw');
  const asSticker = args.includes('-sticker');

  if (query === "") {
    await session.reply(message, await getDialogue(sql, i18n, 'images', 'help', 'command.images.help'));
    return;
  }

  if (isNsfw && !await isNsfwEnabled(ctx)) {
    await session.reply(message, i18n.t('extras.nsfw_blocked', { prefix: message.prefix ?? '!' }));
    return;
  }

  const useSafe = isSafe || !isNsfw;

  await session.reply(message, await waitReply(sql, i18n));
  logger.debug('images: search', { query, safe: useSafe });

  let images: GimagesResult['images'] = [];
  try {
    const gimages = require('@killovsky/gimages') as Gimages;
    const res     = await gimages.get({ query, safe: useSafe, showerror: false });

    // A biblioteca reutiliza o mesmo objeto de resposta entre chamadas, por isso a cópia.
    const failed = res.error || res.search?.error === true;
    images       = failed ? [] : [...res.images];

    if (failed) {
      logger.warn('images: search failed', { query, message: res.message ?? res.search?.message });
    }
  } catch (err) {
    logger.error('images: gimages failed', { err: String(err) });
    await session.reply(message, await getDialogue(sql, i18n, 'images', 'not_found', 'command.images.not_found', { query }));
    return;
  }

  if (images.length === 0) {
    await session.reply(message, await getDialogue(sql, i18n, 'images', 'not_found', 'command.images.not_found', { query }));
    return;
  }

  const limit = isAll ? Math.min(5, images.length) : 1;
  const pick  = isTop ? 0 : Math.floor(randomFloat() * Math.min(15, images.length));
  const media = asSticker ? indexer.serviceOrNull<IMedia>('iris/media') : null;
  let sent    = 0;

  for (let i = 0; i < limit; i++) {
    const item = images[isAll ? i : pick];
    if (item?.url == null) continue;

    try {
      let buf = await fetchBuffer(item.url);
      if (buf.length === 0) continue;

      if (asSticker && media != null) {
        buf = await media.toSticker(buf, { packName: 'Íris', authorName: 'KillovSky', stickerType: 'default' });
        await session.sendMedia(message.chat.id, buf, { asSticker: true, quotedMessage: message });
      } else {
        await session.sendMedia(message.chat.id, buf, { caption: `🔍 *${query}*`, quotedMessage: message });
      }
      sent++;
    } catch (err) {
      logger.warn('images: send failed', { url: item.url, err: String(err) });
    }

    if (isAll && i < limit - 1) await new Promise((r) => setTimeout(r, 2_500));
  }

  if (sent === 0) {
    await session.reply(message, await getDialogue(sql, i18n, 'images', 'not_found', 'command.images.not_found', { query }));
  }
}

export const meta = {
  name:          'images',
  aliases:       ['img', 'imagem', 'image', 'foto', 'search', 'buscar'],
  description:   'Busca imagens da web via @killovsky/gimages.',
  requiredLevel: 'user' as const,
  usage:         '!img <busca> [-sticker] [-top] [-all] [-safe] [-nsfw]',
  category:      'media',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
