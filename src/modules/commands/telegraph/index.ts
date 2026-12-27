// Faz upload de imagens/GIFs/vídeos para o Telegraph e retorna link público.
//
// Uso:
//   !telegraph           → upload da mídia citada ou enviada junto
//   !tgh                 → alias

import { createRequire } from 'module';
import type { CommandModule, CommandContext } from '../contracts.js';

const require = createRequire(import.meta.url);

interface TelegraphModule {
  upload(image: Buffer | string, filetp?: string): Promise<TelegraphResponse>;
}

// O módulo retorna images: [{src: 'https://telegra.ph/...', error: false}]
interface TelegraphImageItem {
  src:    string;
  error:  boolean | string;
}

interface TelegraphResponse {
  error:      boolean;
  code:       number;
  error_msg?: string;
  images?:    TelegraphImageItem[] | { src: string; error: string };  // array normal ou objeto de erro
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, logger } = ctx;

  if (ctx.argl.includes('--help')) {
    await session.reply(message, i18n.t('command.telegraph.help'));
    return;
  }

  await session.reactWork(message, '📤');

  // Tenta obter mídia da mensagem direta ou da mensagem citada (pré-baixada pelo dispatcher)
  let mediaBuffer: Buffer | null = null;
  let mimeType   = 'image/jpeg';

  try {
    // 1) Buffer da mensagem direta (pré-baixado pelo dispatcher)
    if (ctx.media.buffer != null) {
      mediaBuffer = ctx.media.buffer;
      mimeType    = ctx.media.mimetype !== "" ? ctx.media.mimetype : mimeType;
    }
    // 2) Buffer da mensagem citada (pré-baixado pelo dispatcher)
    else if ((message.quotedMessage as { mediaBuffer?: Buffer } | undefined)?.mediaBuffer != null) {
      mediaBuffer = (message.quotedMessage as { mediaBuffer: Buffer }).mediaBuffer;
      mimeType    = ctx.quoted.mimetype !== "" ? ctx.quoted.mimetype : mimeType;
    }
    // 3) Fallback: baixa via session.downloadMedia()
    else {
      const target = message.hasMedia ? message : message.quotedMessage;
      if (target != null) {
        const downloaded = await session.downloadMedia(target);
        if (downloaded != null) {
          mediaBuffer = downloaded.buffer;
          mimeType    = downloaded.mimetype ?? mimeType;
        }
      }
    }
  } catch (err) {
    logger.warn('telegraph: download failed', { err: String(err) });
  }

  if (mediaBuffer == null) {
    await session.reactWork(message, '❌');
    await session.reply(message, i18n.t('command.telegraph.no_media'));
    return;
  }

  // Detecta extensão pelo mimetype
  const extMap: Record<string, string> = {
    'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png',
    'image/gif': 'gif', 'video/mp4': 'mp4', 'image/webp': 'jpg',
  };
  const ext = extMap[mimeType] ?? 'jpg';

  try {
    const telegraph = require('@killovsky/telegraph') as TelegraphModule;
    const result    = await telegraph.upload(mediaBuffer, ext);

    // O módulo retorna result.images como array de {src, error} ou objeto de erro
    const firstImg  = Array.isArray(result.images) ? result.images[0] : undefined;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    const uploadUrl = (firstImg != null && firstImg.error == null) ? firstImg.src : undefined;

    if (result.error || uploadUrl == null) {
      logger.warn('telegraph: upload failed', { code: result.code, msg: result.error_msg });
      await session.reactWork(message, '❌');
      await session.reply(message, i18n.t('command.telegraph.error'));
      return;
    }

    logger.debug('telegraph: uploaded', { url: uploadUrl });
    await session.reactWork(message, '✅');
    await session.reply(message, i18n.t('command.telegraph.result', { url: uploadUrl }));

  } catch (err) {
    logger.error('telegraph error', { error: String(err) });
    await session.reactWork(message, '❌');
    await session.reply(message, i18n.t('command.telegraph.error'));
  }
}

export const meta = {
  name:          'telegraph',
  aliases:       ['telegraph', 'tgh', 'upload', 'hostimg', 'imghost'],
  description:   'Faz upload de imagem/GIF/vídeo para o Telegraph e retorna link público.',
  requiredLevel: 'user' as const,
  usage:         '!tgh (com imagem/vídeo/GIF citado ou anexado)',
  category:      'media',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
