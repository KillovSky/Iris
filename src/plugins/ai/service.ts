// Serviço de IA: escolhe o provedor, faz fallback, aplica limites e guarda o histórico.

import { Gate } from '../../utils/gate.js';
import { redact, sleep } from './http.js';
import {
  ProviderError,
  type ChatMessage, type ImageProvider, type ImageRequest, type TextProvider,
} from './types.js';

export interface AiSettings {
  readonly textEnabled:         boolean;
  readonly imageEnabled:        boolean;
  readonly systemPrompt:        string;
  readonly temperature:         number;
  readonly maxTokens:           number;
  /** Mensagens (usuário + IA) lembradas por conversa. */
  readonly historyMessages:     number;
  readonly historyTtlMs:        number;
  readonly userCooldownMs:      number;
  readonly imageCooldownMs:     number;
  readonly maxPromptChars:      number;
  readonly imagesPerHour:       number;
  /** Tempo em que um provedor que falhou é pulado. */
  readonly providerCooldownMs:  number;
  readonly maxConcurrentText:   number;
  readonly maxConcurrentImage:  number;
  readonly blockedTerms:        readonly string[];
  readonly image: {
    readonly width:    number;
    readonly height:   number;
    readonly steps:    number;
    readonly guidance: number;
    readonly negative: string;
    readonly maxSide:  number;
    readonly retries:  number;
    readonly backOffMs: number;
  };
}

export type AskFailure = 'disabled' | 'no_provider' | 'no_vision' | 'cooldown' | 'too_long' | 'empty' | 'failed';
export type AskResult =
  | { readonly ok: true;  readonly text: string; readonly provider: string }
  | { readonly ok: false; readonly reason: AskFailure; readonly retryAfterMs?: number; readonly detail?: string };

export interface AskOptions {
  readonly images?:   readonly Buffer[];
  /** `false` não lê nem grava o histórico (tarefas pontuais, como escrever um prompt). */
  readonly remember?: boolean;
  /** Instrução extra de sistema para esta pergunta. */
  readonly system?:   string;
}

export type ImagineFailure = 'disabled' | 'no_provider' | 'cooldown' | 'limit' | 'too_long' | 'empty' | 'blocked' | 'failed';
export type ImagineResult =
  | { readonly ok: true;  readonly buffer: Buffer; readonly provider: string; readonly local: boolean }
  | { readonly ok: false; readonly reason: ImagineFailure; readonly retryAfterMs?: number; readonly detail?: string };

export interface ImagineOptions {
  readonly width?:    number;
  readonly height?:   number;
  readonly seed?:     number;
  readonly negative?: string;
  /** Usa só este provedor. */
  readonly via?:      string;
}

export interface AiStatus {
  readonly textEnabled:  boolean;
  readonly imageEnabled: boolean;
  readonly text:  readonly { id: string; vision: boolean; down: boolean; lastError?: string }[];
  readonly image: readonly { id: string; local: boolean; down: boolean; lastError?: string }[];
}

/** Contrato público do serviço `iris/ai`. */
export interface IAi {
  ask(userId: string, text: string, options?: AskOptions): Promise<AskResult>;
  imagine(userId: string, prompt: string, options?: ImagineOptions): Promise<ImagineResult>;
  clearHistory(userId: string): void;
  status(): AiStatus;
  /** Formato usado pelo `!chat`. */
  complete(text: string, options: { userId: string }): Promise<{ text: string } | null>;
  generateImage(prompt: string): Promise<{ buffer: ArrayBuffer } | null>;
}

interface Health { downUntil: number; lastError?: string }
interface History { messages: ChatMessage[]; at: number }

const IMAGE_MAGIC: readonly (readonly number[])[] = [[0x89, 0x50, 0x4e, 0x47], [0xff, 0xd8, 0xff], [0x47, 0x49, 0x46, 0x38]];

/** Confere se os bytes são mesmo uma imagem (PNG, JPEG, GIF ou WebP). */
export function looksLikeImage(bytes: Buffer): boolean {
  if (IMAGE_MAGIC.some((magic) => magic.every((b, i) => bytes[i] === b))) return true;
  return bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
}

const toArrayBuffer = (buf: Buffer): ArrayBuffer => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;

export class AiService implements IAi {
  readonly #text:     readonly TextProvider[];
  readonly #image:    readonly ImageProvider[];
  readonly #settings: AiSettings;
  readonly #now:      () => number;
  readonly #health  = new Map<string, Health>();
  readonly #history = new Map<string, History>();
  readonly #lastText  = new Map<string, number>();
  readonly #lastImage = new Map<string, number>();
  readonly #imageLog  = new Map<string, number[]>();
  readonly #textGate:  Gate;
  readonly #imageGate: Gate;

  constructor(text: readonly TextProvider[], image: readonly ImageProvider[], settings: AiSettings, now: () => number = Date.now) {
    this.#text = text; this.#image = image; this.#settings = settings; this.#now = now;
    this.#textGate  = new Gate(Math.max(1, settings.maxConcurrentText));
    this.#imageGate = new Gate(Math.max(1, settings.maxConcurrentImage));
  }

  // Saúde dos provedores

  #isDown(id: string): boolean { return (this.#health.get(id)?.downUntil ?? 0) > this.#now(); }

  #fail(id: string, err: unknown): string {
    const message = redact(err instanceof Error ? err.message : String(err));
    this.#health.set(id, { downUntil: this.#now() + this.#settings.providerCooldownMs, lastError: message });
    return message;
  }

  #ok(id: string): void { this.#health.delete(id); }

  /**
   * Provedores fora do período de espera primeiro; se todos falharam há pouco, tenta todos mesmo
   * assim.
   */
  #ordered<T extends { id: string }>(list: readonly T[]): T[] {
    const up = list.filter((p) => !this.#isDown(p.id));
    return up.length > 0 ? up : [...list];
  }

  #cooldown(map: Map<string, number>, userId: string, ms: number): number {
    const last = map.get(userId);
    return last == null ? 0 : Math.max(0, last + ms - this.#now());
  }

  // Texto

  async ask(userId: string, text: string, options: AskOptions = {}): Promise<AskResult> {
    const s = this.#settings;
    if (!s.textEnabled) return { ok: false, reason: 'disabled' };
    if (this.#text.length === 0) return { ok: false, reason: 'no_provider' };

    const question = text.trim();
    const images   = options.images ?? [];
    if (question === '' && images.length === 0) return { ok: false, reason: 'empty' };
    if (question.length > s.maxPromptChars) return { ok: false, reason: 'too_long' };

    const candidates = images.length > 0 ? this.#text.filter((p) => p.vision) : this.#text;
    if (candidates.length === 0) return { ok: false, reason: 'no_vision' };

    const wait = this.#cooldown(this.#lastText, userId, s.userCooldownMs);
    if (wait > 0) return { ok: false, reason: 'cooldown', retryAfterMs: wait };
    this.#lastText.set(userId, this.#now());

    const remember = options.remember !== false;
    const past     = remember ? this.#recall(userId) : [];
    const system   = [s.systemPrompt, options.system].filter((p): p is string => p != null && p !== '').join('\n\n');
    const messages: ChatMessage[] = [
      ...(system !== '' ? [{ role: 'system' as const, content: system }] : []),
      ...past,
      { role: 'user', content: question !== '' ? question : '(imagem sem texto)', ...(images.length > 0 ? { images } : {}) },
    ];

    let detail = '';
    for (const provider of this.#ordered(candidates)) {
      try {
        const answer = (await this.#textGate.run(() => provider.chat({ messages, temperature: s.temperature, maxTokens: s.maxTokens }))).trim();
        if (answer === '') throw new ProviderError(`${provider.id}: resposta vazia`, true);
        this.#ok(provider.id);
        if (remember) this.#remember(userId, [...past, { role: 'user', content: images.length > 0 ? `${question} [imagem]`.trim() : question }, { role: 'assistant', content: answer }]);
        return { ok: true, text: answer, provider: provider.id };
      } catch (err) {
        detail = this.#fail(provider.id, err);
      }
    }
    return { ok: false, reason: 'failed', detail };
  }

  #recall(userId: string): ChatMessage[] {
    const entry = this.#history.get(userId);
    if (entry == null) return [];
    if (this.#now() - entry.at > this.#settings.historyTtlMs) { this.#history.delete(userId); return []; }
    return entry.messages;
  }

  #remember(userId: string, messages: ChatMessage[]): void {
    this.#history.set(userId, { messages: messages.slice(-Math.max(0, this.#settings.historyMessages)), at: this.#now() });
  }

  clearHistory(userId: string): void { this.#history.delete(userId); }

  // Imagem

  async imagine(userId: string, prompt: string, options: ImagineOptions = {}): Promise<ImagineResult> {
    const s = this.#settings;
    if (!s.imageEnabled) return { ok: false, reason: 'disabled' };
    if (this.#image.length === 0) return { ok: false, reason: 'no_provider' };

    const clean = prompt.trim();
    if (clean === '') return { ok: false, reason: 'empty' };
    if (clean.length > s.maxPromptChars) return { ok: false, reason: 'too_long' };
    const lower = clean.toLowerCase();
    if (s.blockedTerms.some((term) => term !== '' && lower.includes(term.toLowerCase()))) return { ok: false, reason: 'blocked' };

    const pool = options.via != null ? this.#image.filter((p) => p.id === options.via) : this.#image;
    if (pool.length === 0) return { ok: false, reason: 'no_provider', ...(options.via != null ? { detail: options.via } : {}) };

    const wait = this.#cooldown(this.#lastImage, userId, s.imageCooldownMs);
    if (wait > 0) return { ok: false, reason: 'cooldown', retryAfterMs: wait };

    const hourAgo = this.#now() - 3_600_000;
    const recent  = (this.#imageLog.get(userId) ?? []).filter((t) => t > hourAgo);
    if (s.imagesPerHour > 0 && recent.length >= s.imagesPerHour) {
      return { ok: false, reason: 'limit', retryAfterMs: (recent[0] ?? this.#now()) + 3_600_000 - this.#now() };
    }
    this.#lastImage.set(userId, this.#now());

    const side = (value: number | undefined, fallback: number): number =>
      Math.max(256, Math.min(s.image.maxSide, Math.round((value ?? fallback) / 8) * 8));
    const request: ImageRequest = {
      prompt: clean, negative: options.negative ?? s.image.negative,
      width: side(options.width, s.image.width), height: side(options.height, s.image.height),
      steps: s.image.steps, guidance: s.image.guidance,
      ...(options.seed != null ? { seed: options.seed } : {}),
    };

    let detail = '';
    for (const provider of this.#ordered(pool)) {
      for (let attempt = 0; attempt <= s.image.retries; attempt++) {
        try {
          const bytes = await this.#imageGate.run(() => provider.generate(request));
          if (!looksLikeImage(bytes)) throw new ProviderError(`${provider.id}: a resposta não é uma imagem`, false);
          this.#ok(provider.id);
          this.#imageLog.set(userId, [...recent, this.#now()]);
          return { ok: true, buffer: bytes, provider: provider.id, local: provider.local };
        } catch (err) {
          detail = this.#fail(provider.id, err);
          if (!(err instanceof ProviderError && err.retryable) || attempt === s.image.retries) break;
          await sleep(s.image.backOffMs * (attempt + 1));
        }
      }
    }
    return { ok: false, reason: 'failed', detail };
  }

  status(): AiStatus {
    const health = (id: string): { down: boolean; lastError?: string } => {
      const h = this.#health.get(id);
      return { down: this.#isDown(id), ...(h?.lastError != null ? { lastError: h.lastError } : {}) };
    };
    return {
      textEnabled: this.#settings.textEnabled, imageEnabled: this.#settings.imageEnabled,
      text:  this.#text.map((p) => ({ id: p.id, vision: p.vision, ...health(p.id) })),
      image: this.#image.map((p) => ({ id: p.id, local: p.local, ...health(p.id) })),
    };
  }

  // Interface usada pelo `!chat`.

  async complete(text: string, options: { userId: string }): Promise<{ text: string } | null> {
    const r = await this.ask(options.userId, text);
    return r.ok ? { text: r.text } : null;
  }

  async generateImage(prompt: string): Promise<{ buffer: ArrayBuffer } | null> {
    const r = await this.imagine('legacy', prompt);
    return r.ok ? { buffer: toArrayBuffer(r.buffer) } : null;
  }
}
