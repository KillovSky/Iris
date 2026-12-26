// Memes gerados por bibliotecas (canvafy, canvacord e sharp).

import { createRequire } from 'node:module';
import type sharpFactory from 'sharp';
import type { Sharp } from 'sharp';

type SharpFactory = typeof sharpFactory;

const require = createRequire(import.meta.url);

/** Limite de download de uma imagem de origem. */
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;

export interface LibMemeOptions {
  /** Texto livre do comando (usado por `colorfy` e pelos memes de texto). */
  readonly text: string;
  /** Flags `--nome` presentes no comando. */
  readonly flags: ReadonlySet<string>;
}

export interface LibMemeResult {
  readonly buffer: Buffer;
  /** `true` quando o resultado é um GIF. */
  readonly gif:    boolean;
}

type Source = Buffer;
type Renderer = (images: Source[], options: LibMemeOptions) => Promise<Buffer>;

interface MemeSpec {
  /** Quantas imagens o meme usa no mínimo (as de perfil completam as faltantes). */
  readonly images: number;
  readonly render: Renderer;
  readonly gif?:   boolean;
}

interface CanvafyImageApi { [name: string]: (...args: unknown[]) => Promise<Buffer> }
interface CanvacordApi    { [name: string]: (...args: unknown[]) => Promise<Buffer> }

function loadCanvafy(): CanvafyImageApi {
  return (require('canvafy') as { Image: CanvafyImageApi }).Image;
}

async function loadCanvacord(): Promise<CanvacordApi> {
  return ((await import('canvacord')) as unknown as { canvacord: CanvacordApi }).canvacord;
}

async function loadSharp(): Promise<SharpFactory> {
  const mod = await import('sharp');
  return mod.default;
}

/** Devolve o valor ou falha com uma mensagem clara (evita `!` espalhado). */
function need<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} indisponível`);
  return value;
}

const canvafy = (fn: string): Renderer => async ([a, b]) => {
  const api = loadCanvafy();
  const call = api[fn];
  if (call == null) throw new Error(`canvafy não tem Image.${fn}`);
  return b != null ? call(a, b) : call(a);
};

const canvacord = (fn: string, argCount = 1): Renderer => async (images) => {
  const api  = await loadCanvacord();
  const call = api[fn];
  if (call == null) throw new Error(`canvacord não tem ${fn}`);
  return call(...images.slice(0, argCount));
};

/** Aplica uma transformação do sharp e devolve PNG. */
const sharpFilter = (apply: (img: Sharp, size: { width: number; height: number }) => Sharp): Renderer =>
  async ([source]) => {
    const sharp = await loadSharp();
    const base  = sharp(need(source, 'imagem')).rotate();
    const { width, height } = await base.metadata();
    return apply(base, { width, height }).png().toBuffer();
  };

const CIRCLE_MASK = (size: number): Buffer =>
  Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`);

const SEPIA_MATRIX: [[number, number, number], [number, number, number], [number, number, number]] = [
  [0.393, 0.769, 0.189],
  [0.349, 0.686, 0.168],
  [0.272, 0.534, 0.131],
];

/** Meme "wasted": imagem em tons de cinza com o selo do GTA por cima. */
const wasted: Renderer = async ([source]) => {
  const sharp    = await loadSharp();
  const { ImageFactory } = await import('canvacord');
  const overlay  = await fetchBuffer(ImageFactory.WASTED);
  const base     = sharp(need(source, 'imagem')).rotate();
  const { width, height } = await base.metadata();
  const stamp = await sharp(overlay)
    .resize({ width: Math.round(width * 0.9), height: Math.round(height * 0.9), fit: 'inside' })
    .toBuffer();
  return base.greyscale().composite([{ input: stamp, gravity: 'centre' }]).png().toBuffer();
};

const jail: Renderer = async (images, { flags }) => {
  const api = await loadCanvacord();
  return need(api['jail'], 'jail')(need(images[0], 'imagem'), flags.has('--grey') || flags.has('--cinza'));
};

const distracted: Renderer = async (images) => {
  const api = await loadCanvacord();
  return need(api['distracted'], 'distracted')(need(images[0], 'imagem'), images[1], images[2] ?? null);
};

const COLOR_NAMES: Readonly<Record<string, string>> = {
  vermelho: '#e53935', azul: '#1e88e5', verde: '#43a047', amarelo: '#fdd835',
  rosa: '#ec407a', roxo: '#8e24aa', laranja: '#fb8c00', preto: '#000000',
  branco: '#ffffff', cinza: '#9e9e9e', marrom: '#6d4c41', ciano: '#00acc1',
};

/** Aceita `#rrggbb`, `rrggbb`, nomes CSS em inglês ou os nomes em português acima. */
function parseColor(text: string): string {
  const word = text.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (word === '') return '#e53935';
  if (/^#?[0-9a-f]{3}$|^#?[0-9a-f]{6}$/.test(word)) return word.startsWith('#') ? word : `#${word}`;
  return COLOR_NAMES[word] ?? word;
}

const colorfy: Renderer = async (images, { text }) => {
  const api = await loadCanvacord();
  return need(api['colorfy'], 'colorfy')(need(images[0], 'imagem'), parseColor(text));
};

/** `darkness` escurece em N níveis (padrão 60); sem o número a imagem sairia preta. */
const darkness: Renderer = async ([source], { text }) => {
  const api    = loadCanvafy();
  const amount = Number(/\d+/.exec(text)?.[0] ?? 60);
  return need(api['darkness'], 'darkness')(source, Math.min(255, Math.max(1, amount)));
};

const triggered: Renderer = async (images) => {
  const api = await loadCanvacord();
  return need(api['triggered'], 'triggered')(need(images[0], 'imagem'), true);
};

/** Memes por nome. */
const SPECS: Readonly<Record<string, MemeSpec>> = {
  // canvafy
  gay:       { images: 1, render: canvafy('gay') },
  batslap:   { images: 2, render: canvafy('batslap') },
  beautiful: { images: 1, render: canvafy('beautiful') },
  greyscale: { images: 1, render: canvafy('greyscale') },
  invert:    { images: 1, render: canvafy('invert') },
  affect:    { images: 1, render: canvafy('affect') },
  darkness:  { images: 1, render: darkness },
  // `delete` e `apagar` pertencem ao comando de moderação, por isso `deleted`.
  deleted:   { images: 1, render: canvafy('delete') },
  // canvacord
  rainbow:   { images: 1, render: canvacord('rainbow') },
  trash:     { images: 1, render: canvacord('trash') },
  facepalm:  { images: 1, render: canvacord('facepalm') },
  rip:       { images: 1, render: canvacord('rip') },
  hitler:    { images: 1, render: canvacord('hitler') },
  shit:      { images: 1, render: canvacord('shit') },
  wanted:    { images: 1, render: canvacord('wanted') },
  kiss:      { images: 2, render: canvacord('kiss', 2) },
  spank:     { images: 2, render: canvacord('spank', 2) },
  slap:      { images: 2, render: canvacord('slap', 2) },
  bed:       { images: 2, render: canvacord('bed', 2) },
  fuse:      { images: 2, render: canvacord('fuse', 2) },
  distracted: { images: 2, render: distracted },
  jail:      { images: 1, render: jail },
  colorfy:   { images: 1, render: colorfy },
  triggered: { images: 1, render: triggered, gif: true },
  wasted:    { images: 1, render: wasted },
  // sharp
  sepia:     { images: 1, render: sharpFilter((img) => img.recomb(SEPIA_MATRIX)) },
  blur:      { images: 1, render: sharpFilter((img) => img.blur(12)) },
  sharpen:   { images: 1, render: sharpFilter((img) => img.sharpen({ sigma: 3, m1: 2, m2: 4 })) },
  burn:      { images: 1, render: sharpFilter((img) => img.modulate({ brightness: 0.6, saturation: 1.6 }).linear(1.25, -15)) },
  pixelate:  { images: 1, render: async ([source]) => {
    const sharp = await loadSharp();
    const { width, height } = await sharp(need(source, 'imagem')).metadata();
    const small = await sharp(need(source, 'imagem')).resize(Math.max(8, Math.round(width / 16)), Math.max(8, Math.round(height / 16)), { fit: 'fill' }).png().toBuffer();
    return sharp(small).resize(width, height, { kernel: 'nearest', fit: 'fill' }).png().toBuffer();
  } },
  circle:    { images: 1, render: sharpFilter((img, { width, height }) => {
    const size = Math.min(width, height);
    return img.resize(size, size, { fit: 'cover' }).composite([{ input: CIRCLE_MASK(size), blend: 'dest-in' }]);
  }) },
};

/** Nome digitado → nome da entrada em `SPECS`. */
export const LIB_MEME_ALIASES: Readonly<Record<string, string>> = {
  grey: 'greyscale', cinza: 'greyscale',
  revert: 'invert', inverter: 'invert',
  later: 'affect',
  beijo: 'kiss',
  lindo: 'beautiful',
  lixo: 'trash',
  trigger: 'triggered',
  deletado: 'deleted',
  dark: 'darkness', escuro: 'darkness',
  cor: 'colorfy',
  prisao: 'jail', prisão: 'jail',
  procurado: 'wanted',
  cama: 'bed',
};

/** Todos os nomes que este serviço atende (entradas + apelidos). */
export const LIB_MEME_NAMES: ReadonlySet<string> = new Set([...Object.keys(SPECS), ...Object.keys(LIB_MEME_ALIASES)]);

export function resolveLibMeme(name: string): { key: string; images: number } | null {
  const key  = LIB_MEME_ALIASES[name] ?? name;
  const spec = SPECS[key];
  return spec != null ? { key, images: spec.images } : null;
}

/** Baixa uma imagem (ou lê um buffer já pronto) com limite de tamanho e de tempo. */
export async function fetchBuffer(source: string | Buffer): Promise<Buffer> {
  if (Buffer.isBuffer(source)) return source;
  const response = await fetch(source, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`download falhou (${String(response.status)})`);
  const length = Number(response.headers.get('content-length') ?? 0);
  if (length > MAX_SOURCE_BYTES) throw new Error('imagem grande demais');
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > MAX_SOURCE_BYTES) throw new Error('imagem grande demais');
  return data;
}

/** Gera o meme `name`. */
export async function renderLibMeme(
  name:    string,
  sources: readonly (string | Buffer)[],
  options: LibMemeOptions,
): Promise<LibMemeResult> {
  const resolved = resolveLibMeme(name);
  if (resolved == null) throw new Error(`meme desconhecido: ${name}`);
  const spec = need(SPECS[resolved.key], resolved.key);

  const wanted = Math.max(spec.images, resolved.key === 'distracted' ? Math.min(sources.length, 3) : 0);
  const usable = sources.filter((s) => s !== '').slice(0, wanted);
  if (usable.length === 0) throw new Error('nenhuma imagem disponível');
  while (usable.length < spec.images) usable.push(need(usable[usable.length - 1], 'imagem'));

  const images = await Promise.all(usable.map(fetchBuffer));
  return { buffer: await spec.render(images, options), gif: spec.gif === true };
}
