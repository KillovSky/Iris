// Utilitários de resolução de fontes de imagem para comandos de mídia.

import https from 'node:https';
import http  from 'node:http';
import type { CommandContext } from '../modules/commands/contracts.js';
import type { ISession }       from '../plugins/session/contracts.js';

const FALLBACK_URLS = [
  'https://http.cat/418.jpg',
  'https://http.dog/418.jpg',
  'https://http.cat/420.jpg',
] as const;

const URL_RE = /^https?:\/\/.+/i;
export function isUrl(s: string): boolean { return URL_RE.test(s); }

export function fetchBuffer(url: string, timeoutMs = 15_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proto  = url.startsWith('https') ? https : http;
    const chunks: Buffer[] = [];

    const req = proto.get(url, { timeout: timeoutMs }, (res) => {
      // Seguir redirecionamentos (máx 3)
      if (res.statusCode != null && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location != null) {
        fetchBuffer(res.headers.location, timeoutMs).then(resolve).catch(reject);
        return;
      }
      if (res.statusCode != null && res.statusCode >= 400) {
        reject(new Error(`HTTP ${res.statusCode} ao buscar ${url}`));
        return;
      }
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => { resolve(Buffer.concat(chunks)); });
      res.on('error', reject);
    });

    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error(`Timeout ao buscar ${url}`)); });
  });
}

export interface ImageSource {
  /** Buffer da imagem pronto para uso, se disponível. */
  readonly buffer?: Buffer;
  /** URL pública da imagem (alternativa ao buffer). */
  readonly url?: string;
  /** De onde veio esta fonte. */
  readonly origin:
    | 'message-media'
    | 'quoted-media'
    | 'mention-pfp'
    | 'quoted-author-pfp'
    | 'self-pfp'
    | 'arg-url'
    | 'fallback';
}

export interface ResolvedImages {
  /** Todas as fontes encontradas, em ordem de prioridade. */
  readonly sources: readonly ImageSource[];
  /** Obtém URL ou buffer da Nth fonte (0-indexado). */
  getUrl(index?: number): string;
  /** Obtém o Buffer da Nth fonte baixando a URL se necessário. */
  getBuffer(index?: number): Promise<Buffer>;
}

type RawMsg = Record<string, unknown>;

function extractMediaUrl(raw: unknown): string | undefined {
  if (!Boolean(raw) || typeof raw !== 'object') return undefined;
  const obj = raw as RawMsg;

  // Campos comuns de URL no proto Baileys
  for (const key of ['url', 'directPath', 'downloadUrl']) {
    if (typeof obj[key] === 'string') return obj[key];
  }

  // Nested: imageMessage, videoMessage, stickerMessage, documentMessage
  for (const key of ['imageMessage','videoMessage','stickerMessage','documentMessage','thumbnailUrl']) {
    if (Boolean(obj[key]) && typeof obj[key] === 'object') {
      const nested = extractMediaUrl(obj[key]);
      if (nested != null) return nested;
    }
  }

  return undefined;
}

function extractMediaBuffer(raw: unknown): Buffer | undefined {
  if (!Boolean(raw) || typeof raw !== 'object') return undefined;
  const obj = raw as RawMsg;

  // downloadedMedia é populado pelo session após download automático
  const dm = obj['downloadedMedia'];
  if (dm instanceof Buffer) return dm;
  if (typeof dm === 'string') return Buffer.from(dm, 'base64');

  return undefined;
}

async function fetchProfilePicture(
  jid: string,
  session: ISession,
): Promise<string | undefined> {
  try {
    // Tenta getProfilePictureUrl (ISession correto) e variantes legadas
    const legacy = session as unknown as {
      getProfilePicture?(jid: string): Promise<string | null | undefined>;
      profilePictureUrl?(jid: string, type: string): Promise<string | null | undefined>;
    };
    const url: string | null | undefined = await (
      (session as Partial<typeof session>).getProfilePictureUrl?.(jid, 'low') ??
      legacy.getProfilePicture?.(jid) ??
      legacy.profilePictureUrl?.(jid, 'image') ??
      null
    );
    return url ?? undefined;
  } catch {
    return undefined;
  }
}

/** Resolve todas as fontes de imagem disponíveis para o contexto atual. */
export async function resolveImageSources(
  ctx: CommandContext,
  opts: {
    /** URLs extras passadas diretamente (ex: de args). */
    extraUrls?: string[];
    /** Se false, não tenta buscar foto de perfil (mais rápido). */
    profilePics?: boolean;
    /** URLs de fallback customizadas. */
    fallbackUrls?: string[];
  } = {},
): Promise<ResolvedImages> {
  const { message, session } = ctx;
  const { extraUrls = [], profilePics = true, fallbackUrls = [...FALLBACK_URLS] } = opts;

  const sources: ImageSource[] = [];

  // 1. Mídia da mensagem atual
  const currentRaw = message.raw as RawMsg | undefined;
  const currentBuf = extractMediaBuffer(currentRaw);
  const currentUrl = extractMediaUrl(currentRaw);
  if (currentBuf != null) {
    sources.push({ buffer: currentBuf, origin: 'message-media' });
  } else if (currentUrl != null) {
    sources.push({ url: currentUrl, origin: 'message-media' });
  }

  // 2. Mídia da mensagem citada
  // O dispatcher pre-baixa a mídia citada e injeta em quotedMessage.mediaBuffer.
  // Tentamos o buffer direto primeiro; como fallback, tentamos extrair URL do raw.
  const quotedMsg = message.quotedMessage;
  if (quotedMsg != null) {
    const quotedBuf =
      (quotedMsg as unknown as { mediaBuffer?: Buffer }).mediaBuffer ??
      extractMediaBuffer(quotedMsg.raw);
    const quotedUrl = quotedBuf != null ? undefined : extractMediaUrl(quotedMsg.raw);
    if (quotedBuf != null) {
      sources.push({ buffer: quotedBuf, origin: 'quoted-media' });
    } else if (quotedUrl != null) {
      sources.push({ url: quotedUrl, origin: 'quoted-media' });
    }
  }

  // 3. Foto de perfil do mencionado
  if (profilePics) {
    for (const mentionJid of message.mentions ?? []) {
      const pfpUrl = await fetchProfilePicture(mentionJid, session);
      if (pfpUrl != null) sources.push({ url: pfpUrl, origin: 'mention-pfp' });
    }

    // 4. Foto de perfil do autor da mensagem citada
    const quotedAuthor = message.quotedMessage?.sender.id;
    if (quotedAuthor != null) {
      const pfpUrl = await fetchProfilePicture(quotedAuthor, session);
      if (pfpUrl != null) sources.push({ url: pfpUrl, origin: 'quoted-author-pfp' });
    }

    // 5. Foto de perfil do remetente
    const selfPfp = await fetchProfilePicture(ctx.message.sender.id, session);
    if (selfPfp != null) sources.push({ url: selfPfp, origin: 'self-pfp' });
  }

  // 6. URLs dos argumentos
  for (const url of extraUrls) {
    sources.push({ url, origin: 'arg-url' });
  }

  // 7. Fallbacks
  for (const url of fallbackUrls) {
    sources.push({ url, origin: 'fallback' });
  }

  // API de acesso
  function getUrl(index = 0): string {
    const src = sources[index];
    if (src == null) return fallbackUrls[0] ?? '';
    if (src.url != null) return src.url;
    if (src.buffer != null) return `data:image/jpeg;base64,${src.buffer.toString('base64')}`;
    return fallbackUrls[0] ?? '';
  }

  async function getBuffer(index = 0): Promise<Buffer> {
    const src = sources[index];
    if (src == null) return fetchBuffer(fallbackUrls[0] ?? 'https://http.cat/418.jpg');
    if (src.buffer != null) return src.buffer;
    if (src.url != null)    return fetchBuffer(src.url);
    return fetchBuffer(fallbackUrls[0] ?? 'https://http.cat/418.jpg');
  }

  return Object.freeze({ sources, getUrl, getBuffer });
}
