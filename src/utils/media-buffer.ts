// Obtém o buffer da mídia de um comando: anexada à mensagem, citada, de um link ou baixada do
// WhatsApp.

import type { CommandContext }                 from '../modules/commands/contracts.js';
import { resolveQuotedMedia, type QuotedMediaKind } from './quoted-resolver.js';
import { fetchBuffer, isUrl }                  from './media.js';

export interface ResolvedBuffer {
  readonly buffer:   Buffer;
  readonly kind:     QuotedMediaKind;
  readonly mimetype: string;
  /** `true` quando a mídia veio da mensagem citada, e não da própria mensagem. */
  readonly quoted:   boolean;
}

/**
 * Procura a mídia do tipo pedido, nesta ordem: mensagem atual, mensagem citada e, só quando `allowUrl`
 * é verdadeiro, o primeiro link nos argumentos.
 */
export async function resolveMediaBuffer(
  ctx:  CommandContext,
  kind: QuotedMediaKind = 'any',
  allowUrl = true,
): Promise<ResolvedBuffer | null> {
  const { message, session, logger, args } = ctx;

  const found = resolveQuotedMedia(ctx, kind);
  if (found?.buffer != null && found.buffer.length > 0) {
    return { buffer: found.buffer, kind: found.kind, mimetype: found.mimetype, quoted: found.depth !== -1 };
  }

  if (found?.url != null) {
    try { return { buffer: await fetchBuffer(found.url, 20_000), kind: found.kind, mimetype: found.mimetype, quoted: found.depth !== -1 }; }
    catch (err) { logger.warn('media-buffer: falha ao baixar a URL da mídia', { err: String(err) }); }
  }

  if (found != null) {
    const target = found.depth === -1 ? message : (message.quotedMessage ?? message);
    try {
      const download = await session.downloadMedia(target);
      if (download?.buffer != null && download.buffer.length > 0) {
        return { buffer: download.buffer, kind: found.kind, mimetype: found.mimetype, quoted: found.depth !== -1 };
      }
    } catch (err) {
      logger.warn('media-buffer: downloadMedia falhou', { err: String(err) });
    }
  }

  if (allowUrl) {
    const link = args.find((a) => isUrl(a));
    if (link != null) {
      try { return { buffer: await fetchBuffer(link, 20_000), kind: 'any', mimetype: '', quoted: false }; }
      catch (err) { logger.warn('media-buffer: falha ao baixar o link', { err: String(err) }); }
    }
  }
  return null;
}

/** Procura um áudio na mensagem atual ou na citada. */
export function resolveAudioBuffer(ctx: CommandContext): Promise<ResolvedBuffer | null> {
  return resolveMediaBuffer(ctx, 'audio', false);
}
