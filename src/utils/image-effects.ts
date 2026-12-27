// Efeitos criativos de imagem para o comando `!filtro`, feitos com o sharp.

import type sharpFactory from 'sharp';
import { escapeXml } from './image-text.js';

export interface EffectOptions {
  /** Intensidade de 1 a 10 (cada efeito usa como faz sentido). */
  readonly intensity: number;
  readonly color?:    string;
  readonly side?:     string;
  /** Gerador de números aleatórios; os testes passam um determinístico. */
  readonly random?:   () => number;
}

export interface Effect {
  readonly description: string;
  run(image: Buffer, options: EffectOptions): Promise<Buffer>;
}

const MAX_SIDE = 1024;

type Sharp = typeof sharpFactory;
const loadSharp = async (): Promise<Sharp> => (await import('sharp')).default;

interface Raw { data: Buffer; width: number; height: number }

/** Imagem em RGBA bruto, reduzida ao limite de tamanho. */
async function toRaw(input: Buffer): Promise<Raw> {
  const sharp = await loadSharp();
  const { data, info } = await sharp(input, { failOn: 'none' }).rotate()
    .resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function fromRaw(raw: Raw): Promise<Buffer> {
  const sharp = await loadSharp();
  return sharp(raw.data, { raw: { width: raw.width, height: raw.height, channels: 4 } }).png().toBuffer();
}

const clamp = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Desloca os canais de cor lateralmente e devolve o quadro novo. */
function shiftChannels(src: Raw, redShift: number, blueShift: number): Raw {
  const { data, width, height } = src;
  const out = Buffer.from(data);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = (y * width + Math.min(width - 1, Math.max(0, x + redShift))) * 4;
      const b = (y * width + Math.min(width - 1, Math.max(0, x + blueShift))) * 4;
      out[i]     = data[r] ?? 0;
      out[i + 2] = data[b + 2] ?? 0;
    }
  }
  return { data: out, width, height };
}

const glitch: Effect = {
  description: 'Falhas de sinal: cores deslocadas e faixas trocadas',
  async run(input, { intensity, random = Math.random }) {
    const base  = await toRaw(input);
    const shift = Math.max(2, Math.round((base.width / 100) * intensity * 0.6));
    const frame = shiftChannels(base, -shift, shift);
    const { data, width, height } = frame;
    const bands = 4 + intensity;
    for (let n = 0; n < bands; n++) {
      const top    = Math.floor(random() * height);
      const band   = Math.max(2, Math.floor(random() * (height / 12)));
      const offset = Math.floor((random() - 0.5) * width * 0.25 * (intensity / 5));
      for (let y = top; y < Math.min(height, top + band); y++) {
        const row = Buffer.from(data.subarray(y * width * 4, (y + 1) * width * 4));
        for (let x = 0; x < width; x++) {
          const from = ((x - offset + width) % width) * 4;
          row.copy(data, (y * width + x) * 4, from, from + 4);
        }
      }
    }
    return fromRaw(frame);
  },
};

const RAMP = ' .:-=+*#%@';

const ascii: Effect = {
  description: 'Arte ASCII verde em fundo preto',
  async run(input, { intensity, color }) {
    const sharp = await loadSharp();
    const cols  = 50 + intensity * 8;
    const meta  = await sharp(input, { failOn: 'none' }).rotate().metadata();
    const rows  = Math.max(8, Math.round(cols * (((meta.height as number | undefined) ?? 1) / ((meta.width as number | undefined) ?? 1)) * 0.5));
    const { data, info } = await sharp(input, { failOn: 'none' }).rotate().greyscale().normalise()
      .resize(cols, rows, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    const lines: string[] = [];
    for (let y = 0; y < info.height; y++) {
      let line = '';
      for (let x = 0; x < info.width; x++) line += RAMP.charAt(Math.min(RAMP.length - 1, Math.floor(((data[y * info.width + x] ?? 0) / 256) * RAMP.length)));
      lines.push(line);
    }
    const cell = 8; const lineH = 14;
    const tspans = lines.map((l, i) => `<text x="8" y="${String(14 + i * lineH)}" xml:space="preserve">${escapeXml(l)}</text>`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(cols * cell + 16)}" height="${String(rows * lineH + 20)}"><rect width="100%" height="100%" fill="#050805"/><g font-family="DejaVu Sans Mono, Courier New, monospace" font-size="13" fill="${color ?? '#38ff6a'}" textLength="${String(cols * cell)}">${tspans}</g></svg>`;
    return sharp(Buffer.from(svg)).png().toBuffer();
  },
};

const popart: Effect = {
  description: 'Quatro painéis coloridos, estilo Andy Warhol',
  async run(input) {
    const sharp = await loadSharp();
    const size  = 384;
    const base  = await sharp(input, { failOn: 'none' }).rotate().resize(size, size, { fit: 'cover' }).greyscale().normalise().linear(1.4, -30).toBuffer();
    const tints = ['#ff3d71', '#2ec4ff', '#ffd23f', '#7cff6b'];
    const tiles = await Promise.all(tints.map((t) => sharp(base).tint(t).modulate({ saturation: 1.8 }).png().toBuffer()));
    return sharp({ create: { width: size * 2, height: size * 2, channels: 3, background: '#ffffff' } })
      .composite(tiles.map((t, i) => ({ input: t, left: (i % 2) * size, top: Math.floor(i / 2) * size }))).png().toBuffer();
  },
};

const PALETTES: readonly [string, string][] = [['#0b1d51', '#ffb703'], ['#2b0a3d', '#ff5fa2'], ['#00171f', '#00f5d4'], ['#1b1b1b', '#f4f1de']];

const duotone: Effect = {
  description: 'Duas cores, das sombras às luzes (use -cor)',
  async run(input, { color, random = Math.random }) {
    const base = await toRaw(input);
    const [dark, light] = color != null ? ['#101020', color] as [string, string] : (PALETTES[Math.floor(random() * PALETTES.length)] ?? PALETTES[0]!);
    const a = hexToRgb(dark); const b = hexToRgb(light);
    const { data } = base;
    for (let i = 0; i < data.length; i += 4) {
      const lum = ((data[i] ?? 0) * 0.299 + (data[i + 1] ?? 0) * 0.587 + (data[i + 2] ?? 0) * 0.114) / 255;
      data[i]     = clamp(a[0] + (b[0] - a[0]) * lum);
      data[i + 1] = clamp(a[1] + (b[1] - a[1]) * lum);
      data[i + 2] = clamp(a[2] + (b[2] - a[2]) * lum);
    }
    return fromRaw(base);
  },
};

const vhs: Effect = {
  description: 'Fita VHS: cores borradas, linhas e chuvisco',
  async run(input, { intensity, random = Math.random }) {
    const sharp = await loadSharp();
    const blurred = await sharp(input, { failOn: 'none' }).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true }).blur(0.8 + intensity * 0.15).modulate({ saturation: 1.3 }).png().toBuffer();
    const frame = shiftChannels(await toRaw(blurred), -Math.ceil(intensity / 2) - 1, Math.ceil(intensity / 2) + 1);
    const { data, width, height } = frame;
    for (let y = 0; y < height; y++) {
      const dim = y % 3 === 0 ? 0.78 : 1;
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const noise = (random() - 0.5) * 6 * intensity;
        data[i]     = clamp((data[i] ?? 0) * dim + noise);
        data[i + 1] = clamp((data[i + 1] ?? 0) * dim + noise);
        data[i + 2] = clamp((data[i + 2] ?? 0) * dim + noise);
      }
    }
    return fromRaw(frame);
  },
};

/**
 * Mapa de bordas por diferença de desfoques (a diferença entre um desfoque leve e um forte realça os
 * contornos).
 */
async function edgeMap(input: Buffer, boost: number): Promise<Buffer> {
  const sharp = await loadSharp();
  const grey = await sharp(input, { failOn: 'none' }).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
    .greyscale().png().toBuffer();
  const soft = await sharp(grey).blur(0.7).png().toBuffer();
  const wide = await sharp(grey).blur(2.2).png().toBuffer();
  const diff = await sharp(soft).composite([{ input: wide, blend: 'difference' }]).png().toBuffer();
  return sharp(diff).linear(boost, 0).png().toBuffer();
}

const sketch: Effect = {
  description: 'Desenho a lápis, só os contornos',
  async run(input, { intensity }) {
    const sharp = await loadSharp();
    return sharp(await edgeMap(input, 2 + intensity * 0.8)).flatten({ background: '#000' }).negate({ alpha: false }).png().toBuffer();
  },
};

const neon: Effect = {
  description: 'Contornos brilhando sobre fundo escuro (use -cor)',
  async run(input, { color, intensity }) {
    const sharp = await loadSharp();
    const edges = await sharp(await edgeMap(input, 3 + intensity * 0.9)).tint(color ?? '#00ffd5').png().toBuffer();
    const glow  = await sharp(edges).blur(3 + intensity).toBuffer();
    return sharp(edges).composite([{ input: glow, blend: 'screen' }, { input: edges, blend: 'screen' }]).png().toBuffer();
  },
};

const mirror: Effect = {
  description: 'Espelha uma metade (-lado esquerda|direita|cima|baixo)',
  async run(input, { side = 'esquerda' }) {
    const sharp = await loadSharp();
    const { data, info } = await sharp(input, { failOn: 'none' }).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true }).toBuffer({ resolveWithObject: true });
    const w = info.width; const h = info.height;
    const vertical = ['cima', 'baixo', 'top', 'bottom', 'up', 'down'].includes(side);
    const first    = ['esquerda', 'left', 'cima', 'top', 'up'].includes(side);
    const half = vertical ? Math.floor(h / 2) : Math.floor(w / 2);
    const region = vertical
      ? { left: 0, top: first ? 0 : h - half, width: w, height: half }
      : { left: first ? 0 : w - half, top: 0, width: half, height: h };
    const kept = await sharp(data).extract(region).toBuffer();
    const copy = vertical ? await sharp(kept).flip().toBuffer() : await sharp(kept).flop().toBuffer();
    const canvas = sharp({ create: { width: vertical ? w : half * 2, height: vertical ? half * 2 : h, channels: 4, background: '#00000000' } });
    const layers = vertical
      ? (first ? [{ input: kept, left: 0, top: 0 }, { input: copy, left: 0, top: half }] : [{ input: copy, left: 0, top: 0 }, { input: kept, left: 0, top: half }])
      : (first ? [{ input: kept, left: 0, top: 0 }, { input: copy, left: half, top: 0 }] : [{ input: copy, left: 0, top: 0 }, { input: kept, left: half, top: 0 }]);
    return canvas.composite(layers).png().toBuffer();
  },
};

const kaleido: Effect = {
  description: 'Caleidoscópio: um quadrante repetido em quatro',
  async run(input) {
    const sharp = await loadSharp();
    const size = 512;
    const quarter = await sharp(input, { failOn: 'none' }).rotate().resize(size, size, { fit: 'cover' }).extract({ left: 0, top: 0, width: size / 2, height: size / 2 }).toBuffer();
    const flop = await sharp(quarter).flop().toBuffer();
    const flip = await sharp(quarter).flip().toBuffer();
    const both = await sharp(quarter).flip().flop().toBuffer();
    return sharp({ create: { width: size, height: size, channels: 3, background: '#000' } })
      .composite([{ input: quarter, left: 0, top: 0 }, { input: flop, left: size / 2, top: 0 }, { input: flip, left: 0, top: size / 2 }, { input: both, left: size / 2, top: size / 2 }]).png().toBuffer();
  },
};

const polaroid: Effect = {
  description: 'Foto instantânea com moldura branca e leve inclinação',
  async run(input) {
    const sharp = await loadSharp();
    const photo = await sharp(input, { failOn: 'none' }).rotate().resize(640, 640, { fit: 'cover' }).modulate({ saturation: 0.9, brightness: 1.03 }).toBuffer();
    const frame = await sharp({ create: { width: 700, height: 780, channels: 4, background: '#fbfaf5' } }).composite([{ input: photo, left: 30, top: 30 }]).png().toBuffer();
    const tilted = await sharp(frame).rotate(-4, { background: '#00000000' }).toBuffer();
    const meta = await sharp(tilted).metadata();
    const shadow = Buffer.from(`<svg width="${String((meta.width as number | undefined) ?? 0)}" height="${String((meta.height as number | undefined) ?? 0)}"><rect x="14" y="18" width="${String(((meta.width as number | undefined) ?? 0) - 28)}" height="${String(((meta.height as number | undefined) ?? 0) - 28)}" fill="#000" opacity="0.35"/></svg>`);
    const blurredShadow = await sharp(shadow).blur(14).png().toBuffer();
    return sharp({ create: { width: ((meta.width as number | undefined) ?? 0) + 60, height: ((meta.height as number | undefined) ?? 0) + 60, channels: 4, background: '#e4e0d6' } })
      .composite([{ input: blurredShadow, left: 30, top: 34 }, { input: tilted, left: 30, top: 30 }]).png().toBuffer();
  },
};

const vinheta: Effect = {
  description: 'Bordas escuras e cores mais quentes, como foto de cinema',
  async run(input, { intensity }) {
    const sharp = await loadSharp();
    const base = await sharp(input, { failOn: 'none' }).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true }).modulate({ saturation: 1.15 }).tint('#ffe9d2').toBuffer();
    const meta = await sharp(base).metadata();
    const w = (meta.width as number | undefined) ?? 512; const h = (meta.height as number | undefined) ?? 512;
    const svg = Buffer.from(`<svg width="${String(w)}" height="${String(h)}"><defs><radialGradient id="v" cx="50%" cy="50%" r="75%"><stop offset="45%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="${String(0.35 + intensity * 0.06)}"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#v)"/></svg>`);
    return sharp(base).composite([{ input: svg }]).png().toBuffer();
  },
};

export const EFFECTS: Readonly<Record<string, Effect>> = { glitch, ascii, popart, duotone, vhs, sketch, neon, mirror, kaleido, polaroid, vinheta };

/** Nomes alternativos aceitos no comando. */
export const EFFECT_ALIASES: Readonly<Record<string, string>> = {
  'ascii-art': 'ascii', texto: 'ascii', warhol: 'popart', pop: 'popart', dupla: 'duotone', fita: 'vhs',
  lapis: 'sketch', lápis: 'sketch', desenho: 'sketch', espelho: 'mirror', caleidoscopio: 'kaleido', caleidoscópio: 'kaleido',
  instantanea: 'polaroid', instantânea: 'polaroid', cinema: 'vinheta', vignette: 'vinheta', brilho: 'neon',
};

export function resolveEffect(name: string): string | null {
  const key = name.toLowerCase();
  const canonical = EFFECT_ALIASES[key] ?? key;
  return canonical in EFFECTS ? canonical : null;
}
