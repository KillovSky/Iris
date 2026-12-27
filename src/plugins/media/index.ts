// Plugin de processamento de mídia da Íris.

import { BasePlugin }        from '../base-plugin.js';
import { parseConfig }       from '../../utils/config.js';
import type { PluginContext } from '../../contracts/plugin.js';
import type { BaseEvent }    from '../../contracts/event-bus.js';

/** Opções de processamento de imagem. */
export interface ImageProcessOptions {
  /** Nível de blur gaussiano (1–100). */
  blur?:         number;
  /** Fator de brilho (0.1–3.0). */
  brightness?:   number;
  /** Fator de saturação (0–3). */
  saturation?:   number;
  /** Largura de saída em pixels. */
  width?:        number;
  /** Altura de saída em pixels. */
  height?:       number;
  /** Formato de saída. */
  format?:       'jpeg' | 'png' | 'webp' | 'gif';
  /** Qualidade (1–100, apenas jpeg/webp). */
  quality?:      number;
  /** Converte para grayscale. */
  grayscale?:    boolean;
  /** Rotação em graus (0, 90, 180, 270). */
  rotate?:       number;
  /** Espelha horizontalmente. */
  flipX?:        boolean;
  /** Espelha verticalmente. */
  flipY?:        boolean;
}

/** Opções de criação de sticker WebP. */
export interface StickerOptions {
  readonly packName:   string;
  readonly authorName: string;
  /** 'default' = fit, 'crop' = cover, 'full' = contain */
  readonly stickerType?: 'default' | 'crop' | 'full';
  readonly quality?:     number;
}

/** Resultado de processamento de imagem. */
export interface ProcessedImage {
  readonly buffer:  Buffer;
  readonly format:  string;
  readonly width?:  number;
  readonly height?: number;
}

/** Evento emitido após processamento de mídia. */
export interface MediaProcessedEvent extends BaseEvent {
  readonly type:       'media:processed';
  readonly operation:  string;
  readonly sizeBytes:  number;
  readonly durationMs: number;
}

/** Contrato do processador de imagem - intercambiável. */
export interface IMediaProcessor {
  readonly name:     string;
  readonly available: boolean;
  process(buffer: Buffer, opts: ImageProcessOptions): Promise<ProcessedImage>;
  toSticker(buffer: Buffer, opts: StickerOptions): Promise<Buffer>;
  toWebP(buffer: Buffer): Promise<Buffer>;
}

/** Contrato público do MediaPlugin. */
export interface IMedia {
  /** Processa uma imagem com as opções dadas. */
  process(buffer: Buffer, opts?: ImageProcessOptions): Promise<ProcessedImage>;
  /** Converte buffer em sticker WebP. */
  toSticker(buffer: Buffer, opts: StickerOptions): Promise<Buffer>;
  /** Busca o buffer de uma URL. */
  fetchBuffer(url: string, timeoutMs?: number): Promise<Buffer>;
  /** Verifica se uma URL retorna conteúdo. */
  urlExists(url: string): Promise<boolean>;
  /** Nome do processador ativo. */
  readonly processorName: string;
}

class NoopProcessor implements IMediaProcessor {
  readonly name      = 'noop';
  readonly available = true; // sempre disponível (não faz nada)

  async process(buffer: Buffer, _opts: ImageProcessOptions): Promise<ProcessedImage> {
    return { buffer, format: 'unknown' };
  }

  async toSticker(buffer: Buffer, _opts: StickerOptions): Promise<Buffer> {
    return buffer;
  }

  async toWebP(buffer: Buffer): Promise<Buffer> {
    return buffer;
  }
}

/** Minimal fluent interface used from the dynamically-imported sharp module. */
interface SharpImage {
  grayscale(): SharpImage;
  rotate(deg: number): SharpImage;
  flop(): SharpImage;
  flip(): SharpImage;
  blur(sigma: number): SharpImage;
  modulate(opts: { brightness?: number; saturation?: number }): SharpImage;
  resize(w: number | null, h: number | null, opts?: { fit: string }): SharpImage;
  toFormat(fmt: string, opts?: { quality?: number }): SharpImage;
  webp(opts?: { quality?: number; lossless?: boolean; effort?: number }): SharpImage;
  extend(opts: { top: number; bottom: number; left: number; right: number; background: string }): SharpImage;
  composite(layers: Array<{ input: Buffer | string; gravity?: string; tile?: boolean; blend?: string }>): SharpImage;
  toBuffer(opts: { resolveWithObject: true }): Promise<{ data: Buffer; info: { format: string; width: number; height: number } }>;
  toBuffer(): Promise<Buffer>;
  metadata(): Promise<{ width?: number; height?: number; format?: string }>;
}

interface SharpFactory {
  (input: Buffer | string): SharpImage;
  create(opts: { width: number; height: number; channels: number; background: { r: number; g: number; b: number; alpha: number } }): SharpImage;
}

class SharpProcessor implements IMediaProcessor {
  readonly name      = 'sharp';
  readonly available: boolean;
  readonly #sharp: SharpFactory | null = null;

  constructor(sharpModule: unknown) {
    this.#sharp    = sharpModule as SharpFactory | null;
    this.available = sharpModule !== null;
  }

  async process(buffer: Buffer, opts: ImageProcessOptions): Promise<ProcessedImage> {
    if (this.#sharp == null) return { buffer, format: 'unknown' };

    let img: SharpImage = this.#sharp(buffer);

    // São booleanos com padrão `false`, por isso não usar `!= null`.
    if (opts.grayscale === true) img = img.grayscale();
    if (opts.rotate != null)     img = img.rotate(opts.rotate);
    if (opts.flipX === true)     img = img.flop();
    if (opts.flipY === true)     img = img.flip();
    if (opts.blur != null && opts.blur > 0) img = img.blur(Math.min(opts.blur, 100));

    if (opts.brightness !== undefined || opts.saturation !== undefined) {
      img = img.modulate({
        brightness: opts.brightness ?? 1,
        saturation: opts.saturation ?? 1,
      });
    }

    if (opts.width != null || opts.height != null) {
      img = img.resize(opts.width ?? null, opts.height ?? null, { fit: 'inside' });
    }

    if (opts.format != null) {
      img = img.toFormat(opts.format, { quality: opts.quality ?? 80 });
    }

    const { data, info } = await img.toBuffer({ resolveWithObject: true });
    return { buffer: data, format: info.format, width: info.width, height: info.height };
  }

  async toSticker(buffer: Buffer, opts: StickerOptions): Promise<Buffer> {
    if (this.#sharp == null) return buffer;

    const fitMap: Record<string, string> = {
      default: 'inside', crop: 'cover', full: 'contain',
    };
    const fit = fitMap[opts.stickerType ?? 'default'] ?? 'inside';

    const result = await this.#sharp(buffer)
      .resize(512, 512, { fit })
      .webp({ quality: opts.quality ?? 80 })
      .toBuffer();

    return result;
  }

  async toWebP(buffer: Buffer): Promise<Buffer> {
    if (this.#sharp == null) return buffer;
    return this.#sharp(buffer).webp({ quality: 80 }).toBuffer();
  }
}

interface MediaConfig {
  /** Timeout de fetch em ms. */
  fetchTimeoutMs?: number;
  /** Habilita sharp se disponível. */
  useSharp?:       boolean;
}

export class MediaPlugin extends BasePlugin implements IMedia {
  readonly meta = {
    id:           'iris/media',
    version:      '2.0.0',
    description:  'Processamento de imagens, stickers e buffers de URL',
    dependencies: [] as string[],
  } as const;

  #processor:  IMediaProcessor = new NoopProcessor();
  #fetchTimeout = 30_000;

  get processorName(): string { return this.#processor.name; }

  // Ciclo de vida

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const { config } = parseConfig<MediaConfig>(ctx.config, { fetchTimeoutMs: 30_000, useSharp: true });

    this.#fetchTimeout = config.fetchTimeoutMs ?? 30_000;

    if (config.useSharp !== false) {
      try {
        const sharpMod = await import('sharp');
        this.#processor = new SharpProcessor((sharpMod as Partial<typeof sharpMod>).default ?? sharpMod);
        ctx.logger.info(ctx.i18n.t('media.processor', { name: 'sharp' }));
      } catch {
        ctx.logger.warn(ctx.i18n.t('media.processor_fallback'));
        this.#processor = new NoopProcessor();
      }
    } else {
      ctx.logger.info(ctx.i18n.t('media.processor', { name: 'noop' }));
    }
  }

  // IMedia

  async process(buffer: Buffer, opts: ImageProcessOptions = {}): Promise<ProcessedImage> {
    return this.#processor.process(buffer, opts);
  }

  async toSticker(buffer: Buffer, opts: StickerOptions): Promise<Buffer> {
    return this.#processor.toSticker(buffer, opts);
  }

  async fetchBuffer(url: string, timeoutMs?: number): Promise<Buffer> {
    const ctrl = new AbortController();
    const ms   = timeoutMs ?? this.#fetchTimeout;
    const tid  = setTimeout(() => { ctrl.abort(); }, ms);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
      // Limita a 32 MB para evitar OOM com URLs maliciosas
      const MAX_BYTES = 32 * 1024 * 1024;
      const contentLength = parseInt(res.headers.get('content-length') ?? '0', 10);
      if (contentLength > MAX_BYTES) throw new Error(`Response too large: ${contentLength} bytes`);
      const ab = await res.arrayBuffer();
      if (ab.byteLength > MAX_BYTES) throw new Error(`Response too large: ${ab.byteLength} bytes`);
      return Buffer.from(ab);
    } finally {
      clearTimeout(tid);
    }
  }

  async urlExists(url: string): Promise<boolean> {
    try {
      const ctrl = new AbortController();
      const tid  = setTimeout(() => { ctrl.abort(); }, 10_000);
      const res  = await fetch(url, { method: 'HEAD', signal: ctrl.signal });
      clearTimeout(tid);
      return res.status < 400;
    } catch {
      return false;
    }
  }
}
