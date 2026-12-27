// Motor de stickers do WhatsApp: converte imagem, GIF e vídeo em WebP de 512x512 e grava os
// metadados (pacote, autor, emojis) no chunk EXIF.

import { execFile }                     from 'node:child_process';
import { randomBytes }                  from 'node:crypto';
import { existsSync }                   from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire }                from 'node:module';
import { tmpdir }                       from 'node:os';
import { join }                         from 'node:path';

export type StickerShape = 'default' | 'crop' | 'full' | 'circle' | 'rounded';
export type MediaKind    = 'static' | 'animated-gif' | 'animated-webp' | 'video' | 'unknown';

export interface StickerMeta {
  readonly pack:    string;
  readonly author:  string;
  readonly emojis?: readonly string[];
  readonly id?:     string;
}

export interface StickerBuildOptions extends StickerMeta {
  readonly shape?:      StickerShape;
  readonly grayscale?:  boolean;
  readonly flip?:       boolean;
  /** Legenda desenhada na parte de baixo do sticker. */
  readonly text?:       string;
  /** Multiplicador de velocidade para stickers animados (0.25 a 4). */
  readonly speed?:      number;
  readonly reverse?:    boolean;
  readonly quality?:    number;
  /** Duração máxima, em segundos, de stickers animados. */
  readonly maxSeconds?: number;
}

export interface BuiltSticker {
  readonly buffer:   Buffer;
  readonly animated: boolean;
}

export interface OpusAudio {
  readonly opus:    Buffer;
  readonly seconds: number;
}

const SIZE                 = 512;
const MAX_STATIC_BYTES     = 100 * 1024;
const MAX_ANIMATED_BYTES   = 950 * 1024;
const FFMPEG_TIMEOUT_MS    = 90_000;
const DEFAULT_MAX_SECONDS  = 10;
const requireCjs           = createRequire(import.meta.url);

interface WebpImage {
  load(data: Buffer): Promise<void>;
  save(path: null): Promise<Buffer>;
  exif: Buffer | undefined;
  readonly hasAnim: boolean;
}
type WebpModule = { Image: new () => WebpImage };

let ffmpegBinary: string | null | undefined;

/**
 * Caminho do ffmpeg: `FFMPEG_PATH`, se definido; senão o do `@ffmpeg-installer/ffmpeg` ou, se faltar,
 * o do PATH.
 */
export function ffmpegPath(): string | null {
  const forced = process.env['FFMPEG_PATH'];
  if (forced != null && forced.trim() !== '') return forced.trim();
  if (ffmpegBinary !== undefined) return ffmpegBinary;
  try {
    const installed = (requireCjs('@ffmpeg-installer/ffmpeg') as { path: string }).path;
    ffmpegBinary = existsSync(installed) ? installed : 'ffmpeg';
  } catch {
    ffmpegBinary = 'ffmpeg';
  }
  return ffmpegBinary;
}

function runFfmpeg(args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const bin = ffmpegPath();
    if (bin == null) { reject(new Error('ffmpeg indisponível')); return; }
    execFile(bin, ['-hide_banner', '-nostdin', ...args], { timeout: FFMPEG_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 }, (err, _stdout, stderr) => {
      if (err != null) reject(new Error(`ffmpeg: ${stderr.trim().split('\n').slice(-2).join(' ')}`));
      else resolve(stderr);
    });
  });
}

/** Descobre o tipo da mídia pelos primeiros bytes do arquivo. */
export function detectKind(buf: Buffer): MediaKind {
  if (buf.length < 12) return 'unknown';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'animated-gif';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const extended = buf.length > 21 && buf.toString('ascii', 12, 16) === 'VP8X';
    return extended && ((buf[20] ?? 0) & 0x02) !== 0 ? 'animated-webp' : 'static';
  }
  if (buf.toString('ascii', 4, 8) === 'ftyp') return 'video';
  if (buf.readUInt32BE(0) === 0x1a45dfa3) return 'video';
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'static';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'static';
  return 'unknown';
}

/** Monta o chunk EXIF que o WhatsApp lê como metadados do sticker. */
export function buildExif(meta: StickerMeta): Buffer {
  const json = Buffer.from(JSON.stringify({
    'sticker-pack-id':        meta.id ?? randomBytes(16).toString('hex'),
    'sticker-pack-name':      meta.pack,
    'sticker-pack-publisher': meta.author,
    emojis:                   meta.emojis ?? [],
  }), 'utf-8');
  const header = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
    0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  const exif = Buffer.concat([header, json]);
  exif.writeUInt32LE(json.length, 14);
  return exif;
}

function loadWebpMux(): WebpModule {
  const mod = requireCjs('node-webpmux') as WebpModule & { default?: WebpModule };
  return mod.default ?? mod;
}

/** Troca (ou grava) os metadados de um sticker WebP sem recodificar a imagem. */
export async function setStickerMeta(webp: Buffer, meta: StickerMeta): Promise<Buffer> {
  const image = new (loadWebpMux().Image)();
  await image.load(webp);
  image.exif = buildExif(meta);
  return image.save(null);
}

/** Lê pacote, autor e emojis de um sticker. */
export async function readStickerMeta(webp: Buffer): Promise<(StickerMeta & { animated: boolean }) | null> {
  try {
    const image = new (loadWebpMux().Image)();
    await image.load(webp);
    const exif = image.exif;
    if (exif == null) return null;
    const start = exif.indexOf('{');
    const end   = exif.lastIndexOf('}');
    if (start === -1 || end === -1) return null;
    const data = JSON.parse(exif.toString('utf-8', start, end + 1)) as Record<string, unknown>;
    const text = (v: unknown): string => (typeof v === 'string' ? v : '');
    return {
      pack:     text(data['sticker-pack-name']),
      author:   text(data['sticker-pack-publisher']),
      emojis:   Array.isArray(data['emojis']) ? (data['emojis'] as unknown[]).filter((e): e is string => typeof e === 'string') : [],
      id:       text(data['sticker-pack-id']),
      animated: image.hasAnim,
    };
  } catch {
    return null;
  }
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function wrapText(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (`${current} ${word}`.trim().length > maxChars && current !== '') { lines.push(current); current = word; }
    else current = `${current} ${word}`.trim();
  }
  if (current !== '') lines.push(current);
  return lines.slice(0, 4);
}

/** Camada transparente 512x512 com a legenda, no estilo clássico de meme. */
export function captionOverlaySvg(text: string): Buffer {
  const lines    = wrapText(text.toUpperCase(), 16);
  const fontSize = lines.length > 2 ? 44 : 56;
  const lineGap  = fontSize * 1.1;
  const startY   = SIZE - 24 - (lines.length - 1) * lineGap;
  const spans = lines.map((line, i) =>
    `<text x="256" y="${(startY + i * lineGap).toFixed(0)}" text-anchor="middle" font-family="Impact, Arial Black, DejaVu Sans, sans-serif" font-weight="900" font-size="${String(fontSize)}" fill="#fff" stroke="#000" stroke-width="${String(fontSize / 9)}" stroke-linejoin="round" paint-order="stroke">${escapeXml(line)}</text>`,
  ).join('');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${String(SIZE)}" height="${String(SIZE)}">${spans}</svg>`);
}

/** Máscara SVG da forma (círculo ou retângulo arredondado). */
function maskSvg(shape: StickerShape): Buffer | null {
  if (shape === 'circle')  return Buffer.from(`<svg width="${String(SIZE)}" height="${String(SIZE)}"><circle cx="256" cy="256" r="256"/></svg>`);
  if (shape === 'rounded') return Buffer.from(`<svg width="${String(SIZE)}" height="${String(SIZE)}"><rect width="${String(SIZE)}" height="${String(SIZE)}" rx="96" ry="96"/></svg>`);
  return null;
}

async function buildStatic(input: Buffer, options: StickerBuildOptions): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  const shape = options.shape ?? 'default';
  const fit   = shape === 'crop' || shape === 'circle' || shape === 'rounded' ? 'cover' : shape === 'full' ? 'fill' : 'contain';

  let image = sharp(input, { failOn: 'none' }).rotate();
  if (options.grayscale === true) image = image.grayscale();
  if (options.flip === true)      image = image.flop();
  image = image.resize(SIZE, SIZE, { fit, background: { r: 0, g: 0, b: 0, alpha: 0 } }).ensureAlpha();

  const layers: { input: Buffer; blend?: 'dest-in' | 'over' }[] = [];
  if (options.text != null && options.text.trim() !== '') layers.push({ input: captionOverlaySvg(options.text), blend: 'over' });
  const mask = maskSvg(shape);
  if (mask != null) layers.push({ input: mask, blend: 'dest-in' });
  if (layers.length > 0) image = image.composite(layers);

  let quality = options.quality ?? 80;
  for (;;) {
    const out = await image.clone().webp({ quality, effort: 4 }).toBuffer();
    if (out.length <= MAX_STATIC_BYTES || quality <= 30) return out;
    quality -= 15;
  }
}

const FRAME_BATCH = 8;

/** Camada única com a legenda (se houver) e a máscara da forma, aplicada quadro a quadro. */
function frameLayers(options: StickerBuildOptions, shape: StickerShape): { input: Buffer; blend: 'over' | 'dest-in' }[] {
  const layers: { input: Buffer; blend: 'over' | 'dest-in' }[] = [];
  if (options.text != null && options.text.trim() !== '') layers.push({ input: captionOverlaySvg(options.text), blend: 'over' });
  const mask = maskSvg(shape);
  if (mask != null) layers.push({ input: mask, blend: 'dest-in' });
  return layers;
}

/** Filtro de escala/enquadramento do ffmpeg para a forma pedida (sempre 512x512, RGBA). */
function fitFilter(shape: StickerShape): string {
  const size = String(SIZE);
  if (shape === 'crop' || shape === 'circle' || shape === 'rounded') {
    return `scale=${size}:${size}:force_original_aspect_ratio=increase,crop=${size}:${size},format=rgba`;
  }
  if (shape === 'full') return `scale=${size}:${size},format=rgba`;
  return `scale=${size}:${size}:force_original_aspect_ratio=decrease,format=rgba,pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
}

/** Decodifica a mídia em quadros PNG 512x512 dentro de `framesDir` e devolve os caminhos em ordem. */
async function extractFrames(source: string, framesDir: string, seconds: number, fps: number, options: StickerBuildOptions): Promise<string[]> {
  const speed      = Math.min(4, Math.max(0.25, options.speed ?? 1));
  const shape      = options.shape ?? 'default';
  const sampleRate = fps / speed;
  const chain = [
    `fps=${String(sampleRate)}`,
    ...(options.reverse === true ? ['reverse'] : []),
    ...(options.flip === true ? ['hflip'] : []),
    ...(options.grayscale === true ? ['hue=s=0'] : []),
    fitFilter(shape),
    'setsar=1',
  ];
  await runFfmpeg([
    '-y', '-t', String(seconds * speed), '-i', source,
    '-vf', chain.join(','), '-an', '-pix_fmt', 'rgba', '-r', String(sampleRate),
    '-frames:v', String(Math.ceil(seconds * fps)), '-start_number', '0',
    join(framesDir, 'f%04d.png'),
  ]);
  const files = (await readdir(framesDir)).filter((f) => f.endsWith('.png')).sort();
  if (files.length === 0) throw new Error('ffmpeg: nenhum quadro decodificado');
  return files.map((f) => join(framesDir, f));
}

/** Junta quadros RGBA 512x512 (um buffer só, em sequência) num WebP animado. */
async function encodeRaw(all: Buffer, count: number, fps: number, quality: number): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  return sharp(all, { raw: { width: SIZE, height: SIZE * count, channels: 4, pageHeight: SIZE } })
    .webp({ quality, effort: 4, loop: 0, delay: Array<number>(count).fill(Math.round(1000 / fps)) })
    .toBuffer();
}

/** Monta o WebP animado com o sharp a partir dos quadros (já com legenda e máscara). */
async function encodeAnimated(files: readonly string[], layers: { input: Buffer; blend: 'over' | 'dest-in' }[], fps: number, quality: number): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  const frameBytes = SIZE * SIZE * 4;
  const all = Buffer.alloc(frameBytes * files.length);
  for (let i = 0; i < files.length; i += FRAME_BATCH) {
    const batch = files.slice(i, i + FRAME_BATCH);
    await Promise.all(batch.map(async (file, j) => {
      let image = sharp(file).ensureAlpha();
      if (layers.length > 0) image = image.composite(layers);
      const raw = await image.raw().toBuffer();
      raw.copy(all, (i + j) * frameBytes, 0, frameBytes);
    }));
  }
  return encodeRaw(all, files.length, fps, quality);
}

/**
 * Sticker animado a partir de quadros já prontos (PNG ou WebP, qualquer tamanho: cada um é ajustado a
 * 512x512).
 */
export async function framesToSticker(frames: readonly Buffer[], options: StickerMeta & { readonly fps: number }): Promise<Buffer> {
  if (frames.length === 0) throw new Error('sem quadros');
  const { default: sharp } = await import('sharp');
  const frameBytes = SIZE * SIZE * 4;
  const all = Buffer.alloc(frameBytes * frames.length);
  for (let i = 0; i < frames.length; i++) {
    const raw = await sharp(frames[i], { failOn: 'none' })
      .resize(SIZE, SIZE, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
    raw.copy(all, i * frameBytes, 0, frameBytes);
  }
  let out: Buffer = Buffer.alloc(0);
  for (const quality of [75, 55, 40, 28]) {
    out = await encodeRaw(all, frames.length, options.fps, quality);
    if (out.length <= MAX_ANIMATED_BYTES) break;
  }
  return setStickerMeta(out, {
    pack: options.pack, author: options.author,
    ...(options.emojis != null ? { emojis: options.emojis } : {}),
    ...(options.id != null ? { id: options.id } : {}),
  });
}

async function buildAnimated(input: Buffer, options: StickerBuildOptions): Promise<Buffer> {
  const dir     = await mkdtemp(join(tmpdir(), 'iris-sticker-'));
  const shape   = options.shape ?? 'default';
  const seconds = Math.min(DEFAULT_MAX_SECONDS, Math.max(1, options.maxSeconds ?? DEFAULT_MAX_SECONDS));
  const layers  = frameLayers(options, shape);

  const attempts = [
    { fps: 15, quality: 65 }, { fps: 12, quality: 50 }, { fps: 10, quality: 38 }, { fps: 8, quality: 28 },
  ];

  try {
    const source = join(dir, 'input');
    await writeFile(source, input);
    let out: Buffer | null = null;
    for (const attempt of attempts) {
      const framesDir = join(dir, `frames-${String(attempt.fps)}`);
      await mkdir(framesDir);
      const files = await extractFrames(source, framesDir, seconds, attempt.fps, options);
      out = await encodeAnimated(files, layers, attempt.fps, attempt.quality);
      await rm(framesDir, { recursive: true, force: true });
      if (out.length <= MAX_ANIMATED_BYTES) return out;
    }
    if (out == null) throw new Error('sticker animado não gerado');
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Converte a mídia em sticker, com metadados. */
export async function buildSticker(input: Buffer, options: StickerBuildOptions): Promise<BuiltSticker> {
  const kind = detectKind(input);
  const meta: StickerMeta = {
    pack: options.pack, author: options.author,
    ...(options.emojis != null ? { emojis: options.emojis } : {}),
    ...(options.id != null ? { id: options.id } : {}),
  };

  if (kind === 'animated-webp') {
    return { buffer: await setStickerMeta(input, meta), animated: true };
  }
  if (kind === 'animated-gif' || kind === 'video') {
    return { buffer: await setStickerMeta(await buildAnimated(input, options), meta), animated: true };
  }
  return { buffer: await setStickerMeta(await buildStatic(input, options), meta), animated: false };
}

/** Extrai o áudio do vídeo em Ogg/Opus (formato do sound sticker). */
export async function extractOpus(video: Buffer, maxSeconds = 5): Promise<OpusAudio | null> {
  const dir = await mkdtemp(join(tmpdir(), 'iris-audio-'));
  try {
    const source = join(dir, 'input');
    const output = join(dir, 'out.ogg');
    await writeFile(source, video);
    const encode = (codecArgs: readonly string[]): Promise<string> =>
      runFfmpeg(['-y', '-i', source, '-vn', ...codecArgs, '-b:a', '32k', '-ac', '1', '-ar', '48000', '-t', String(maxSeconds), '-f', 'ogg', output]);
    const noAudio = /does not contain any stream|Output file is empty|matches no streams/i;
    let log: string;
    try {
      try {
        log = await encode(['-c:a', 'libopus']);
      } catch (err) {
        if (noAudio.test(String(err))) return null;
        // Binário sem libopus: usa o encoder Opus nativo do ffmpeg.
        if (!/Unknown encoder|Encoder .* not found|libopus/i.test(String(err))) throw err;
        log = await encode(['-c:a', 'opus', '-strict', '-2']);
      }
    } catch (err) {
      if (noAudio.test(String(err))) return null;
      throw err;
    }
    const marks = [...log.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
    const last  = marks.at(-1);
    const real  = last != null ? Number(last[1]) * 3600 + Number(last[2]) * 60 + parseFloat(last[3] ?? '0') : maxSeconds;
    const opus  = await readFile(output);
    if (opus.length === 0) return null;
    return { opus, seconds: Math.min(maxSeconds, Math.max(1, Math.round(real))) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Converte um sticker (ou qualquer mídia) em PNG, ou em GIF/MP4 quando animado. */
export async function stickerToMedia(webp: Buffer): Promise<{ buffer: Buffer; mimetype: string; animated: boolean }> {
  const { default: sharp } = await import('sharp');
  if (detectKind(webp) !== 'animated-webp') {
    return { buffer: await sharp(webp).png().toBuffer(), mimetype: 'image/png', animated: false };
  }
  // O ffmpeg empacotado não decodifica WebP animado; o sharp lê os quadros.
  const meta = await sharp(webp, { animated: true }).metadata();
  const frames = meta.pages ?? 1;
  const pageHeight = meta.pageHeight ?? (meta as Partial<typeof meta>).height ?? SIZE;
  const delays = meta.delay ?? [];
  const dir = await mkdtemp(join(tmpdir(), 'iris-unsticker-'));
  try {
    const listLines: string[] = [];
    for (let i = 0; i < frames; i++) {
      const frame = join(dir, `f${String(i).padStart(4, '0')}.png`);
      await writeFile(frame, await sharp(webp, { animated: true, page: i, pages: 1 })
        .flatten({ background: '#ffffff' }).png().toBuffer());
      listLines.push(`file '${frame}'`, `duration ${String(Math.max(0.02, (delays[i] ?? 80) / 1000))}`);
    }
    const last = listLines.at(-2);
    if (last != null) listLines.push(last);
    const list = join(dir, 'list.txt');
    const out  = join(dir, 'out.mp4');
    await writeFile(list, listLines.join('\n'));
    await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-vf', `scale=trunc(iw/2)*2:trunc(${String(pageHeight)}/2)*2,format=yuv420p`, '-c:v', 'libx264', '-movflags', '+faststart', '-an', out]);
    return { buffer: await readFile(out), mimetype: 'video/mp4', animated: true };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Largura e altura do primeiro fluxo de vídeo (lidas do log do ffmpeg, que não traz ffprobe). */
export async function videoSize(video: Buffer): Promise<{ width: number; height: number } | null> {
  const dir = await mkdtemp(join(tmpdir(), 'iris-probe-'));
  try {
    const source = join(dir, 'input');
    await writeFile(source, video);
    const log = await new Promise<string>((resolve) => {
      const bin = ffmpegPath();
      if (bin == null) { resolve(''); return; }
      execFile(bin, ['-hide_banner', '-nostdin', '-i', source], { timeout: 20_000 }, (_err, _out, stderr) => { resolve(stderr); });
    });
    const match = /Video:.*?, (\d{2,5})x(\d{2,5})/.exec(log);
    return match != null ? { width: Number(match[1]), height: Number(match[2]) } : null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Primeiro quadro de um vídeo ou GIF, em PNG. */
export async function firstFrame(video: Buffer): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'iris-frame-'));
  try {
    const source = join(dir, 'input');
    const output = join(dir, 'frame.png');
    await writeFile(source, video);
    await runFfmpeg(['-y', '-i', source, '-frames:v', '1', output]);
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Sobrepõe uma camada PNG (do tamanho do vídeo) a um vídeo ou GIF e devolve MP4. */
export async function overlayOnVideo(video: Buffer, overlayPng: Buffer, maxSeconds = 20): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'iris-overlay-'));
  try {
    const source  = join(dir, 'input');
    const overlay = join(dir, 'overlay.png');
    const output  = join(dir, 'out.mp4');
    await writeFile(source, video);
    await writeFile(overlay, overlayPng);
    await runFfmpeg([
      '-y', '-t', String(maxSeconds), '-i', source, '-i', overlay,
      '-filter_complex', '[0:v][1:v]overlay=0:0,format=yuv420p,scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '96k', '-map_metadata', '-1', output,
    ].filter(Boolean));
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Reduz um vídeo ou GIF para `width`x`height` e devolve MP4 (até 20 s). */
export async function scaleVideo(video: Buffer, width: number, height: number): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'iris-scale-'));
  try {
    const source = join(dir, 'input');
    const output = join(dir, 'out.mp4');
    await writeFile(source, video);
    await runFfmpeg(['-y', '-t', '20', '-i', source, '-vf', `scale=${String(width)}:${String(height)}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-c:a', 'aac', output]);
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
