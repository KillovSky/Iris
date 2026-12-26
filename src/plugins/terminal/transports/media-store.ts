// Mídias das conversas do dashboard, baixadas só quando o navegador pede.

import type { IncomingMessage, ISession } from '../../session/contracts.js';

export interface MediaFile {
  readonly buffer:   Buffer;
  readonly mimetype: string;
}

const MAX_SOURCES     = 500;
const MAX_CACHE_BYTES = 64 * 1024 * 1024;

/** Mídia de visualização única não é exibida no dashboard. */
export function isViewOnce(message: IncomingMessage): boolean {
  const raw = (message.raw as { message?: unknown } | undefined)?.message;
  return raw != null && /"viewOnce(Message(V2(Extension)?)?"|":true)/.test(JSON.stringify(raw));
}

export class MediaStore {
  readonly #sources = new Map<string, IncomingMessage>();
  readonly #cache   = new Map<string, MediaFile>();
  readonly #pending = new Map<string, Promise<MediaFile | null>>();
  #cacheBytes = 0;

  remember(message: IncomingMessage): void {
    if (!message.hasMedia || isViewOnce(message)) return;
    this.#sources.set(`${message.chat.id}|${message.id}`, message);
    if (this.#sources.size > MAX_SOURCES) this.#sources.delete(this.#sources.keys().next().value!);
  }

  async load(chatId: string, id: string, session: ISession | null): Promise<MediaFile | null> {
    const key    = `${chatId}|${id}`;
    const cached = this.#cache.get(key);
    if (cached != null) return cached;

    const source = this.#sources.get(key);
    if (source == null) return null;

    // Um vídeo gera várias requisições simultâneas; o download é um só.
    let pending = this.#pending.get(key);
    if (pending == null) {
      pending = this.#download(source, session).finally(() => { this.#pending.delete(key); });
      this.#pending.set(key, pending);
    }
    const file = await pending;
    if (file != null) this.#store(key, file);
    return file;
  }

  async #download(source: IncomingMessage, session: ISession | null): Promise<MediaFile | null> {
    const result = source.mediaBuffer != null
      ? { buffer: source.mediaBuffer, mimetype: undefined }
      : await session?.downloadMedia(source);
    if (result == null) return null;
    return { buffer: result.buffer, mimetype: result.mimetype ?? 'application/octet-stream' };
  }

  #store(key: string, file: MediaFile): void {
    if (this.#cache.has(key) || file.buffer.length > MAX_CACHE_BYTES) return;
    this.#cache.set(key, file);
    this.#cacheBytes += file.buffer.length;
    for (const [oldKey, old] of this.#cache) {
      if (this.#cacheBytes <= MAX_CACHE_BYTES) break;
      this.#cache.delete(oldKey);
      this.#cacheBytes -= old.buffer.length;
    }
  }
}
