// Paleta de cores de uma imagem (k-means) e paletas harmônicas a partir de uma cor.

export interface PaletteColor {
  readonly hex:     string;
  readonly name:    string;
  /** Participação na imagem, de 0 a 1 (0 em paletas geradas de uma cor). */
  readonly share:   number;
}

const NAMED: readonly [string, [number, number, number]][] = [
  ['preto', [0, 0, 0]], ['cinza escuro', [70, 70, 70]], ['cinza', [128, 128, 128]], ['cinza claro', [200, 200, 200]], ['branco', [255, 255, 255]],
  ['vermelho', [220, 30, 30]], ['vinho', [120, 20, 40]], ['rosa', [255, 130, 180]], ['magenta', [220, 30, 160]],
  ['laranja', [255, 140, 0]], ['marrom', [110, 70, 40]], ['bege', [225, 205, 170]], ['amarelo', [250, 220, 30]], ['mostarda', [200, 160, 30]],
  ['verde', [40, 170, 60]], ['verde claro', [140, 220, 120]], ['verde escuro', [20, 90, 40]], ['oliva', [110, 120, 40]], ['turquesa', [30, 190, 180]],
  ['ciano', [30, 200, 230]], ['azul', [40, 100, 230]], ['azul escuro', [20, 40, 120]], ['azul claro', [140, 200, 250]],
  ['roxo', [120, 50, 190]], ['lilás', [190, 150, 230]],
];

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Nome em português da cor básica mais próxima. */
export function colorName(r: number, g: number, b: number): string {
  let best = 'cor'; let bestDistance = Infinity;
  for (const [name, [nr, ng, nb]] of NAMED) {
    const distance = (r - nr) ** 2 + (g - ng) ** 2 + (b - nb) ** 2;
    if (distance < bestDistance) { bestDistance = distance; best = name; }
  }
  return best;
}

/** K-means sobre pixels RGB (`data` em RGB ou RGBA). */
export function dominantColors(data: Uint8Array, channels: number, k: number, iterations = 12): PaletteColor[] {
  const points: [number, number, number][] = [];
  for (let i = 0; i + 2 < data.length; i += channels) {
    if (channels === 4 && (data[i + 3] ?? 255) < 128) continue;
    points.push([data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0]);
  }
  if (points.length === 0) return [];

  // Centros iniciais espalhados pela lista (k-means determinístico).
  let centers = Array.from({ length: k }, (_, i) => points[Math.floor((i + 0.5) * points.length / k)] ?? points[0]!).map((p) => [...p] as [number, number, number]);
  let assignment = new Array<number>(points.length).fill(0);

  for (let step = 0; step < iterations; step++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    assignment = points.map((p, idx) => {
      let best = 0; let bestDistance = Infinity;
      centers.forEach((c, ci) => {
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        if (d < bestDistance) { bestDistance = d; best = ci; }
      });
      const s = sums[best]!;
      s[0]! += p[0]; s[1]! += p[1]; s[2]! += p[2]; s[3]!++;
      void idx;
      return best;
    });
    centers = centers.map((c, ci) => {
      const s = sums[ci]!;
      return (s[3] ?? 0) > 0 ? [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!] as [number, number, number] : c;
    });
  }

  const counts = new Array<number>(k).fill(0);
  for (const a of assignment) counts[a] = (counts[a] ?? 0) + 1;
  return centers
    .map((c, i) => ({ c, share: (counts[i] ?? 0) / points.length }))
    .filter((x) => x.share > 0)
    .sort((a, b) => b.share - a.share)
    .map(({ c, share }) => ({ hex: rgbToHex(c[0], c[1], c[2]), name: colorName(c[0], c[1], c[2]), share }));
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1))); };
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255; const gn = g / 255; const bn = b / 255;
  const max = Math.max(rn, gn, bn); const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2; const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === rn ? ((gn - bn) / d) % 6 : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  return [((h * 60) + 360) % 360, s, l];
}

export type Harmony = 'complementar' | 'analoga' | 'triade' | 'tetrade' | 'monocromatica';

export const HARMONIES: Readonly<Record<Harmony, string>> = {
  complementar: 'Cor oposta no círculo cromático', analoga: 'Cores vizinhas', triade: 'Três cores a 120°',
  tetrade: 'Quatro cores a 90°', monocromatica: 'Variações de brilho da mesma cor',
};

/** Paleta harmônica a partir de uma cor base. */
export function harmony(baseHex: string, kind: Harmony): PaletteColor[] {
  const [r, g, b] = hexToRgb(baseHex);
  const [h, s, l] = rgbToHsl(r, g, b);
  const make = (hue: number, light = l): PaletteColor => {
    const [rr, gg, bb] = hslToRgb(((hue % 360) + 360) % 360, s, Math.max(0.08, Math.min(0.92, light)));
    return { hex: rgbToHex(rr, gg, bb), name: colorName(rr, gg, bb), share: 0 };
  };
  switch (kind) {
    case 'complementar':  return [make(h), make(h, l * 0.75), make(h + 180), make(h + 180, l * 0.75), make(h + 180, Math.min(0.9, l * 1.25))];
    case 'analoga':       return [make(h - 60), make(h - 30), make(h), make(h + 30), make(h + 60)];
    case 'triade':        return [make(h), make(h + 120), make(h + 240), make(h, l * 0.7), make(h + 120, l * 1.2)];
    case 'tetrade':       return [make(h), make(h + 90), make(h + 180), make(h + 270), make(h, l * 0.7)];
    case 'monocromatica': return [0.18, 0.34, 0.5, 0.68, 0.84].map((light) => make(h, light));
  }
}
