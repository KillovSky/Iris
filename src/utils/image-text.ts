// Texto desenhado sobre imagens (legendas de meme e cartões), gerado como SVG e composto pelo
// sharp ou pelo ffmpeg.

export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Quebra o texto em linhas de no máximo `maxChars`, até `maxLines` linhas. */
export function wrapLines(text: string, maxChars: number, maxLines = 4): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = `${current} ${word}`.trim();
    if (candidate.length > maxChars && current !== '') { lines.push(current); current = word; }
    else current = candidate;
  }
  if (current !== '') lines.push(current);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1] ?? ''}…`;
    return kept;
  }
  return lines;
}

const COLOR_NAMES: Readonly<Record<string, string>> = {
  branco: '#ffffff', white: '#ffffff', preto: '#000000', black: '#000000',
  vermelho: '#ff2d2d', red: '#ff2d2d', azul: '#2d7dff', blue: '#2d7dff',
  verde: '#27d34a', green: '#27d34a', amarelo: '#ffe600', yellow: '#ffe600',
  rosa: '#ff5fb2', pink: '#ff5fb2', roxo: '#9b4dff', purple: '#9b4dff',
  laranja: '#ff8a00', orange: '#ff8a00', ciano: '#14d9e6', cyan: '#14d9e6',
};

/** Interpreta `#rrggbb`, `rrggbb`, `#rgb` ou um nome de cor (pt/en). */
export function parseColor(input: string | undefined, fallback: string): string {
  const word = (input ?? '').trim().toLowerCase();
  if (word === '') return fallback;
  if (/^#?[0-9a-f]{6}$/.test(word)) return word.startsWith('#') ? word : `#${word}`;
  if (/^#?[0-9a-f]{3}$/.test(word)) {
    const hex = word.replace('#', '');
    return `#${Array.from(hex).map((c) => c + c).join('')}`;
  }
  return COLOR_NAMES[word] ?? fallback;
}

export interface CaptionOptions {
  readonly top?:    string;
  readonly bottom?: string;
  readonly color?:  string;
  readonly stroke?: string;
}

/**
 * Camada transparente do tamanho da mídia com legenda no estilo clássico de meme: texto em maiúsculas,
 * branco com contorno preto, no topo e/ou embaixo.
 */
export function memeCaptionSvg(width: number, height: number, options: CaptionOptions): Buffer {
  const color  = options.color ?? '#ffffff';
  const stroke = options.stroke ?? '#000000';
  const base   = Math.max(18, Math.min(width / 9, height / 6));
  const block = (text: string, position: 'top' | 'bottom'): string => {
    const maxChars = Math.max(6, Math.floor(width / (base * 0.62)));
    const lines    = wrapLines(text.toUpperCase(), maxChars, 3);
    const size     = lines.length > 2 ? base * 0.8 : base;
    const gap      = size * 1.12;
    const margin   = size * 0.35 + size;
    const firstY   = position === 'top' ? margin : height - size * 0.35 - (lines.length - 1) * gap;
    return lines.map((line, i) =>
      `<text x="${(width / 2).toFixed(0)}" y="${(firstY + i * gap).toFixed(0)}" text-anchor="middle" font-family="Impact, Arial Black, DejaVu Sans, sans-serif" font-weight="900" font-size="${size.toFixed(0)}" fill="${color}" stroke="${stroke}" stroke-width="${(size / 8).toFixed(1)}" stroke-linejoin="round" paint-order="stroke">${escapeXml(line)}</text>`,
    ).join('');
  };
  const parts = [
    options.top    != null && options.top.trim()    !== '' ? block(options.top, 'top') : '',
    options.bottom != null && options.bottom.trim() !== '' ? block(options.bottom, 'bottom') : '',
  ].join('');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}">${parts}</svg>`);
}

export interface CardOptions {
  readonly size?:  number;
  readonly from:   string;
  readonly to:     string;
  readonly color?: string;
}

/** Cartão quadrado com degradê e o texto centralizado (para figurinhas de texto). */
export function textCardSvg(text: string, options: CardOptions): Buffer {
  const size   = options.size ?? 512;
  const lines  = wrapLines(text, 14, 6);
  const font   = lines.length <= 2 ? size * 0.14 : lines.length <= 4 ? size * 0.105 : size * 0.082;
  const gap    = font * 1.2;
  const startY = size / 2 - ((lines.length - 1) * gap) / 2 + font * 0.34;
  const spans  = lines.map((line, i) =>
    `<text x="${String(size / 2)}" y="${(startY + i * gap).toFixed(0)}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="${font.toFixed(0)}" fill="${options.color ?? '#ffffff'}">${escapeXml(line)}</text>`,
  ).join('');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${String(size)}" height="${String(size)}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${options.from}"/><stop offset="1" stop-color="${options.to}"/></linearGradient></defs><rect width="${String(size)}" height="${String(size)}" rx="${String(size * 0.12)}" fill="url(#g)"/>${spans}</svg>`);
}
