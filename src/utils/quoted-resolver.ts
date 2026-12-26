// Resolução robusta de mensagens citadas (quoted) para comandos da Íris.

import type { IncomingMessage } from '../plugins/session/contracts.js';
import type { CommandContext }  from '../modules/commands/contracts.js';

/** Tipos de mídia suportados na resolução */
export type QuotedMediaKind = 'audio' | 'video' | 'image' | 'sticker' | 'document' | 'any';

/** Resultado de resolução de mídia em mensagem quoted */
export interface ResolvedQuotedMedia {
  /** Buffer já descriptografado, quando disponível (preenchido pelo dispatcher). */
  readonly buffer?: Buffer;
  /** URL pública para download direto (fallback quando sem buffer). */
  readonly url?: string;
  /** Caminho direto (directPath) do servidor WhatsApp. */
  readonly directPath?: string;
  /** MIME type detectado. */
  readonly mimetype: string;
  /** Nível de aninhamento onde foi encontrado (0 = quoted direto). */
  readonly depth: number;
  /** Tipo de mídia. */
  readonly kind: QuotedMediaKind;
}

/** Resultado de resolução de texto em mensagem quoted */
export interface ResolvedQuotedText {
  /** Texto encontrado. */
  readonly text: string;
  /** Nível de aninhamento onde foi encontrado. */
  readonly depth: number;
}

/** Mapa de chave Baileys → kind de mídia */
const MEDIA_KEY_MAP: Record<string, QuotedMediaKind> = {
  audioMessage:    'audio',
  ptvMessage:      'audio',   // voice note (círculo)
  videoMessage:    'video',
  imageMessage:    'image',
  stickerMessage:  'sticker',
  documentMessage: 'document',
  documentWithCaptionMessage: 'document',
  viewOnceMessage: 'image',
  viewOnceMessageV2: 'image',
  viewOnceMessageV2Extension: 'image',
};

/** Campos de texto em cada tipo de mensagem Baileys */
const TEXT_FIELD_MAP: Record<string, string[]> = {
  conversation:         ['conversation'],
  extendedTextMessage:  ['text'],
  imageMessage:         ['caption'],
  videoMessage:         ['caption'],
  audioMessage:         ['caption'],
  documentMessage:      ['caption', 'title', 'fileName'],
  stickerMessage:       [],
  pollCreationMessage:  ['name'],
  pollCreationMessageV2: ['name'],
  pollCreationMessageV3: ['name'],
  pollCreationMessageV5: ['name'],
};

/** Máximo de níveis de quoted a percorrer (evita loops infinitos) */
const MAX_QUOTE_DEPTH = 5;

/** Desempacota wrappers de mensagem Baileys (ephemeral, viewOnce, etc.) para chegar ao conteúdo real. */
function unwrapBaileysMessage(msg: Record<string, unknown>): Record<string, unknown> {
  const WRAPPERS = [
    'ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2',
    'viewOnceMessageV2Extension', 'documentWithCaptionMessage',
    'editedMessage', 'associatedChildMessage',
  ];
  let current = msg;
  for (let i = 0; i < 4; i++) {
    let advanced = false;
    for (const w of WRAPPERS) {
      const inner = current[w] as Record<string, unknown> | undefined;
      if (Boolean(inner?.['message'])) {
        current  = inner!['message'] as Record<string, unknown>;
        advanced = true;
        break;
      }
    }
    if (!advanced) break;
  }
  return current;
}

/** Extrai o objeto de conteúdo de mensagem a partir de um raw Baileys. */
function extractMessageContent(raw: unknown): Record<string, unknown> | null {
  if (!Boolean(raw) || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  // Caso A: raw completo do Baileys com campo "message"
  if (Boolean(obj['message']) && typeof obj['message'] === 'object') {
    return unwrapBaileysMessage(obj['message'] as Record<string, unknown>);
  }

  // Caso B: já é o conteúdo (audioMessage, imageMessage, etc.)
  const knownKeys = [...Object.keys(MEDIA_KEY_MAP), ...Object.keys(TEXT_FIELD_MAP)];
  if (Object.keys(obj).some((k) => knownKeys.includes(k))) {
    return unwrapBaileysMessage(obj);
  }

  return null;
}

/** Extrai dados de mídia de um objeto raw Baileys. */
export function extractRawMedia(
  raw: unknown,
  kind: QuotedMediaKind = 'any',
): Omit<ResolvedQuotedMedia, 'depth'> | null {
  const content = extractMessageContent(raw);
  if (content == null) return null;

  const targetKinds = new Set(kind === 'any' ? Object.values(MEDIA_KEY_MAP) : [kind]);

  for (const [msgKey, mediaKind] of Object.entries(MEDIA_KEY_MAP)) {
    if (!targetKinds.has(mediaKind)) continue;

    const inner = content[msgKey] as Record<string, unknown> | undefined;
    if (inner == null) continue;

    const url        = (inner['url']        as string | undefined) ?? undefined;
    const directPath = (inner['directPath'] as string | undefined) ?? undefined;
    const mimetype   = (inner['mimetype']   as string | undefined) ?? '';

    if (url == null && directPath == null && mimetype === "") continue;

    const result: Omit<ResolvedQuotedMedia, 'depth'> = {
      mimetype,
      kind: mediaKind,
    };
    if (url !== undefined)        (result as Record<string, unknown>)['url']        = url;
    if (directPath !== undefined) (result as Record<string, unknown>)['directPath'] = directPath;
    return result;
  }

  return null;
}

/** Percorre a cadeia de quoted messages e retorna todos os níveis como array. */
export function walkQuotedChain(message: IncomingMessage): IncomingMessage[] {
  const chain: IncomingMessage[] = [];
  let current: IncomingMessage | undefined = message.quotedMessage;
  let depth = 0;

  while (current != null && depth < MAX_QUOTE_DEPTH) {
    chain.push(current);
    current = current.quotedMessage;
    depth++;
  }

  return chain;
}

/** Encontra a primeira mídia válida na cadeia de quoted messages. */
export function resolveQuotedMedia(
  ctx: CommandContext,
  kind: QuotedMediaKind = 'any',
): ResolvedQuotedMedia | null {
  // Verifica mensagem direta primeiro
  if (ctx.message.hasMedia) {
    const directKind = ((): QuotedMediaKind | null => {
      const mt = ctx.message.mediaType;
      if (mt === 'audio')    return 'audio';
      if (mt === 'video')    return 'video';
      if (mt === 'image')    return 'image';
      if (mt === 'sticker')  return 'sticker';
      if (mt === 'document') return 'document';
      return null;
    })();

    if (directKind != null && (kind === 'any' || directKind === kind)) {
      const buf = (ctx.message as { mediaBuffer?: Buffer }).mediaBuffer
               ?? (ctx.media.buffer ?? undefined);
      if (buf != null) {
        return {
          buffer:   buf,
          mimetype: ctx.media.mimetype,
          depth:    -1,   // -1 = mensagem direta (não quoted)
          kind:     directKind,
        };
      }
    }
  }

  // Percorre a cadeia de quoted
  const chain = walkQuotedChain(ctx.message);

  for (let depth = 0; depth < chain.length; depth++) {
    const qMsg = chain[depth]!;

    // Tenta buffer já descriptografado
    const buf = (qMsg as unknown as { mediaBuffer?: Buffer }).mediaBuffer;
    if (buf != null) {
      const mime = (qMsg as unknown as { mimetype?: string }).mimetype
                ?? extractRawMedia(qMsg.raw, kind)?.mimetype
                ?? '';
      const rawMedia = extractRawMedia(qMsg.raw, kind);
      if (rawMedia != null || buf != null) {
        const detectedKind = rawMedia?.kind ?? 'any';
        if (kind === 'any' || detectedKind === kind) {
          return {
            buffer:      buf,
            mimetype:    mime !== '' ? mime : (rawMedia?.mimetype ?? ''),
            depth,
            kind:        detectedKind,
          };
        }
      }
    }

    // Tenta extrair URL/directPath do raw
    const rawMedia = extractRawMedia(qMsg.raw, kind);
    if (rawMedia != null && (rawMedia.url ?? rawMedia.directPath)) {
      return { ...rawMedia, depth };
    }
  }

  return null;
}

/** Encontra o primeiro texto válido na cadeia de quoted messages. */
export function resolveQuotedText(
  ctx: CommandContext,
  minLen = 1,
): ResolvedQuotedText | null {
  const chain = walkQuotedChain(ctx.message);

  for (let depth = 0; depth < chain.length; depth++) {
    const qMsg = chain[depth]!;

    // body direto
    const body = (qMsg.body ?? '').trim();
    if (body.length >= minLen) return { text: body, depth };

    // Campos de texto no raw
    const content = extractMessageContent(qMsg.raw);
    if (content == null) continue;

    for (const [msgKey, textFields] of Object.entries(TEXT_FIELD_MAP)) {
      const inner = content[msgKey] as Record<string, unknown> | undefined;
      if (inner == null) continue;
      for (const field of textFields) {
        const val = (inner[field] as string | undefined)?.trim() ?? '';
        if (val.length >= minLen) return { text: val, depth };
      }
    }
  }

  return null;
}
