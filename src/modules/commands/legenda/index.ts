// Legenda no estilo meme em imagem, sticker, GIF ou vídeo.

import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue }                        from '../../../utils/dialogue.js';
import { parseFlags }                         from '../../../utils/flag-parser.js';
import { memeCaptionSvg, parseColor }         from '../../../utils/image-text.js';
import { resolveMediaBuffer }                 from '../../../utils/media-buffer.js';
import { buildSticker, detectKind, overlayOnVideo, scaleVideo, videoSize } from '../../../utils/sticker-engine.js';

const MAX_SIDE = 1280;
const ALIASES: Readonly<Record<string, string>> = {
  '-sticker': '-s', '-fig': '-s', '-color': '-cor', '-outline': '-contorno', '-top': '-topo',
};

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger, sender } = ctx;
  const chatId = message.chat.id;
  const reply  = async (key: string): Promise<void> => {
    await session.reply(message, await getDialogue(sql, i18n, 'legenda', key, `command.legenda.${key}`));
  };

  const { flags, values, rest } = parseFlags(args, ['-cor', '-contorno'], ALIASES);
  if (flags.has('--help') || flags.has('-h') || rest[0] === 'help' || rest[0] === 'ajuda') { await reply('help'); return; }

  const text = rest.filter((w) => !/^https?:\/\//i.test(w)).join(' ').trim();
  if (text === '') { await reply('no_text'); return; }

  const media = await resolveMediaBuffer(ctx, 'any', true);
  if (media == null || media.kind === 'audio') { await reply('no_media'); return; }

  const [first = '', ...others] = text.split('|').map((part) => part.trim());
  const hasPipe = others.length > 0;
  const caption = hasPipe
    ? { top: first, bottom: others.join(' ') }
    : flags.has('-topo') ? { top: first, bottom: '' } : { top: '', bottom: first };
  const style = { color: parseColor(values.get('-cor'), '#ffffff'), stroke: parseColor(values.get('-contorno'), '#000000') };

  await session.reactWork(message, '⏳');
  try {
    const { default: sharp } = await import('sharp');
    const kind = detectKind(media.buffer);
    const moving = kind === 'video' || kind === 'animated-gif' || kind === 'animated-webp';

    if (moving && kind !== 'animated-webp') {
      const size = await videoSize(media.buffer);
      if (size == null) throw new Error('não foi possível ler o tamanho do vídeo');
      const scale  = Math.min(1, MAX_SIDE / Math.max(size.width, size.height));
      const width  = Math.max(2, Math.round(size.width * scale) & ~1);
      const height = Math.max(2, Math.round(size.height * scale) & ~1);
      // O overlay precisa ter o tamanho final do vídeo; o ffmpeg o encaixa em 0:0.
      const overlay = await sharp(memeCaptionSvg(width, height, { ...caption, ...style })).png().toBuffer();
      const scaled  = scale < 1 ? await scaleVideo(media.buffer, width, height) : media.buffer;
      const mp4     = await overlayOnVideo(scaled, overlay);
      if (flags.has('-s')) {
        const sticker = await buildSticker(mp4, { pack: 'Íris', author: sender.name !== '' ? sender.name : 'Íris' });
        await session.sendMedia(chatId, sticker.buffer, { asSticker: true, quotedMessage: message });
      } else {
        await session.sendMedia(chatId, mp4, { mimetype: 'video/mp4', quotedMessage: message });
      }
    } else {
      const base   = sharp(media.buffer, { failOn: 'none' }).rotate();
      const meta   = await base.metadata();
      const dim: { width?: number | undefined; height?: number | undefined } = meta;
      const scale  = Math.min(1, MAX_SIDE / Math.max(dim.width ?? MAX_SIDE, dim.height ?? MAX_SIDE));
      const width  = Math.max(16, Math.round((dim.width ?? 512) * scale));
      const height = Math.max(16, Math.round((dim.height ?? 512) * scale));
      const out = await base.resize(width, height).composite([{ input: memeCaptionSvg(width, height, { ...caption, ...style }) }]).png().toBuffer();
      if (flags.has('-s')) {
        const sticker = await buildSticker(out, { pack: 'Íris', author: sender.name !== '' ? sender.name : 'Íris', shape: 'default' });
        await session.sendMedia(chatId, sticker.buffer, { asSticker: true, quotedMessage: message });
      } else {
        await session.sendMedia(chatId, out, { mimetype: 'image/png', quotedMessage: message });
      }
    }
    await session.reactWork(message, '✅');
  } catch (err) {
    logger.error('Legenda: falha ao gerar', { err: String(err) });
    await session.reactWork(message, '❌');
    await reply('error');
  }
}

export const meta = {
  name:          'legenda',
  aliases:       ['legenda', 'legendar', 'caption', 'memetext', 'impact'],
  description:   'Coloca legenda no estilo meme em imagem, sticker, GIF ou vídeo.',
  requiredLevel: 'user' as const,
  usage:         '!legenda texto de cima | texto de baixo [-s] [-cor azul]',
  category:      'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
