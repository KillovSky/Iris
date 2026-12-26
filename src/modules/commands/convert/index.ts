// Converte stickers e mídias entre formatos.
//
//   !convert / !topng       → sticker → PNG
//   !togif / !tovideo       → sticker animado → GIF/MP4
//   !toaudio                → vídeo → nota de voz PTT
//   !convert --metadata     → metadados do sticker
//   !convert --fps <n>      → FPS para vídeo
//   !convert --time <s>     → duração máxima
//   !convert --grayscale    → escala de cinza
//   !convert --quality <n>  → qualidade de saída
import type { CommandContext } from '../contracts.js';
import type { IMedia }       from '../../../plugins/media/index.js';
import { resolveQuotedMedia } from '../../../utils/quoted-resolver.js';
import { getDialogue }       from '../../../utils/dialogue.js';
import { detectKind, readStickerMeta, stickerToMedia } from '../../../utils/sticker-engine.js';

/** Métodos opcionais que o MediaPlugin pode expor além do contrato público IMedia. */
interface IMediaExtended extends IMedia {
  convertVideo?(buf: Buffer, opts: { fps: number; duration?: number; gif?: boolean }): Promise<Buffer | null>;
  convertAudio?(buf: Buffer, opts: { format: string; codec: string; ptt: boolean }): Promise<Buffer | null>;
}

const MAX_BYTES  = 15 * 1024 * 1024;
const MAX_FPS    = 60;
const MAX_TIME   = 30;

type Mode = 'png' | 'mp4' | 'gif' | 'audio' | 'metadata';

function detectMode(cmd: string, args: readonly string[]): Mode {
  if (['topng', 'toimage', 'toimg'].includes(cmd))  return 'png';
  if (cmd === 'togif')                               return 'gif';
  if (['tovideo', 'tomp4'].includes(cmd))            return 'mp4';
  if (['toaudio', 'toogg', 'toptt'].includes(cmd))   return 'audio';
  if (args.includes('--metadata') || args.includes('--meta')) return 'metadata';
  if (args.includes('--gif'))    return 'gif';
  if (args.includes('--video'))  return 'mp4';
  if (args.includes('--audio'))  return 'audio';
  return 'png';
}

function numArg(args: readonly string[], flag: string, def: number, min = 1, max = 1000): number {
  const i   = args.indexOf(flag);
  if (i === -1) return def;
  const val = parseInt(args[i + 1] ?? '', 10);
  return isNaN(val) ? def : Math.min(max, Math.max(min, val));
}

function isWebp(buf: Buffer): boolean {
  const kind = detectKind(buf);
  return kind === 'animated-webp' || (kind === 'static' && buf.toString('ascii', 0, 4) === 'RIFF');
}

async function resolveBuffer(ctx: CommandContext): Promise<{ buf: Buffer; mime: string } | null> {
  const { message, session, media, logger } = ctx;

  if (media.buffer?.length != null) return { buf: media.buffer, mime: media.mimetype };

  const qm = resolveQuotedMedia(ctx, 'any');
  if (qm?.buffer?.length != null) return { buf: qm.buffer, mime: qm.mimetype };

  if (qm?.url != null) {
    try {
      const res = await fetch(qm.url, { signal: AbortSignal.timeout(20_000) });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length !== 0 && !Number.isNaN(buf.length)) return { buf, mime: qm.mimetype };
      }
    } catch (e) { logger.warn('convert: fetch failed', { e: String(e) }); }
  }

  const target = message.quotedMessage ?? message;
  try {
    const dl = await session.downloadMedia(target);
    if (dl?.buffer.length != null) return { buf: dl.buffer, mime: dl.mimetype ?? '' };
  } catch (e) { logger.warn('convert: downloadMedia failed', { e: String(e) }); }

  return null;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger, indexer } = ctx;
  const cmd    = (message.command ?? 'convert').toLowerCase();
  const chatId = message.chat.id;

  if (args.includes('--help')) {
    await session.reply(message, await getDialogue(sql, i18n, 'convert', 'help', 'command.convert.help'));
    return;
  }

  const mode    = detectMode(cmd, args);
  const fps     = numArg(args, '--fps', 10, 1, MAX_FPS);
  const timeSec = args.includes('--time') ? numArg(args, '--time', 5, 1, MAX_TIME) : null;
  const quality = numArg(args, '--quality', 90, 1, 100);
  const gray    = args.includes('--grayscale');

  const resolved = await resolveBuffer(ctx);
  if (resolved == null) {
    await session.reply(message, await getDialogue(sql, i18n, 'convert', 'no_media', 'command.convert.no_media'));
    return;
  }

  const { buf: buffer } = resolved;

  if (buffer.length > MAX_BYTES) {
    await session.reply(message, i18n.t('command.convert.too_large', { max: String(MAX_BYTES / 1024 / 1024) }));
    return;
  }

  await session.reactWork(message, '⏳');

  const media = indexer.serviceOrNull<IMediaExtended>('iris/media');

  try {
    // Metadados
    if (mode === 'metadata') {
      const info  = isWebp(buffer) ? await readStickerMeta(buffer) : null;
      const lines = info == null ? [] : [
        ...(info.pack   !== '' ? [`*pack:* ${info.pack}`]     : []),
        ...(info.author !== '' ? [`*author:* ${info.author}`] : []),
        ...((info.emojis ?? []).length > 0 ? [`*emojis:* ${(info.emojis ?? []).join(' ')}`] : []),
        `*animated:* ${info.animated ? 'sim' : 'não'}`,
      ];
      await session.reply(message,
        lines.length > 0 ? `🏷️ *Metadados do Sticker*\n\n${lines.join('\n')}`
                     : await getDialogue(sql, i18n, 'convert', 'no_meta', 'command.convert.no_meta'),
      );
      await session.reactWork(message, '✅');
      return;
    }

    // PNG
    if (mode === 'png') {
      if (isWebp(buffer)) {
        const { default: sharp } = await import('sharp');
        let image = sharp(buffer, { failOn: 'none' });
        if (gray) image = image.grayscale();
        await session.sendMedia(chatId, await image.png().toBuffer(), { mimetype: 'image/png', quotedMessage: message });
        await session.reactWork(message, '✅');
        return;
      }
      if (media == null) {
        await session.reactWork(message, '❌');
        await session.reply(message, await getDialogue(sql, i18n, 'convert', 'no_plugin', 'command.convert.no_plugin'));
        return;
      }
      const processed = await media.process(buffer, { format: 'png', grayscale: gray, quality }) as unknown as { buffer: Buffer };
      await session.sendMedia(chatId, processed.buffer, { mimetype: 'image/png', quotedMessage: message });
      await session.reactWork(message, '✅');
      return;
    }

    // GIF / MP4
    if (mode === 'mp4' || mode === 'gif') {
      if (detectKind(buffer) === 'animated-webp') {
        const converted = await stickerToMedia(buffer);
        await session.sendMedia(chatId, converted.buffer, {
          mimetype:      converted.mimetype,
          asGif:         mode === 'gif',
          quotedMessage: message,
        });
        await session.reactWork(message, '✅');
        return;
      }
      if (media == null) {
        await session.reactWork(message, '❌');
        await session.reply(message, await getDialogue(sql, i18n, 'convert', 'no_plugin', 'command.convert.no_plugin'));
        return;
      }

      if (timeSec == null) {
        await session.reactWork(message, '❌');
        await session.reply(message, i18n.t('command.convert.static_needs_time'));
        return;
      }

      if (media.convertVideo == null) {
        await session.reactWork(message, '❌');
        await session.reply(message, await getDialogue(sql, i18n, 'convert', 'no_plugin', 'command.convert.no_plugin'));
        return;
      }

      const out = await media.convertVideo(buffer, { fps, gif: mode === 'gif', duration: timeSec });
      if (out == null) {
        await session.reactWork(message, '❌');
        await session.reply(message, await getDialogue(sql, i18n, 'convert', 'error', 'command.convert.error'));
        return;
      }

      await session.sendMedia(chatId, out, {
        mimetype:     'video/mp4',
        asGif:        mode === 'gif',
        caption:      `🎬 *Convertido*\n_FPS: ${fps} | ${timeSec}s_`,
        quotedMessage: message,
      });
      await session.reactWork(message, '✅');
      return;
    }

    // AUDIO
    // (mode === 'audio' at this point - mp4/gif already handled above)
    {
      if (media == null) {
        await session.reactWork(message, '❌');
        await session.reply(message, await getDialogue(sql, i18n, 'convert', 'no_plugin', 'command.convert.no_plugin'));
        return;
      }

      if (media.convertAudio == null) {
        await session.reactWork(message, '❌');
        await session.reply(message, await getDialogue(sql, i18n, 'convert', 'no_plugin', 'command.convert.no_plugin'));
        return;
      }

      const out = await media.convertAudio(buffer, { format: 'ogg', codec: 'opus', ptt: true });
      if (out == null) {
        await session.reactWork(message, '❌');
        await session.reply(message, await getDialogue(sql, i18n, 'convert', 'error', 'command.convert.error'));
        return;
      }

      await session.sendMedia(chatId, out, {
        mimetype:     'audio/ogg; codecs=opus',
        ptt:          true,
        quotedMessage: message,
      });
      await session.reactWork(message, '✅');
      return;
    }

  } catch (err) {
    logger.error('convert error', { err: String(err), mode });
    await session.reactWork(message, '❌');
    await session.reply(message, await getDialogue(sql, i18n, 'convert', 'error', 'command.convert.error'));
  }
}

export const meta = {
  name:          'convert',
  aliases:       ['convert', 'toimg', 'topng', 'tovideo', 'tomp4', 'togif', 'toaudio', 'toptt'],
  description:   'Converte stickers e mídias entre formatos (PNG, MP4, GIF, PTT).',
  requiredLevel: 'user' as const,
  usage:         '!convert [--metadata|--fps n|--time s|--grayscale|--quality n]',
  category:      'media',
} as const;

export default { handler, meta };
export { handler };
