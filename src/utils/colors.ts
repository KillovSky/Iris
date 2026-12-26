// Sistema de cores ANSI da Íris.

import { randomBytes } from 'node:crypto';

/** Par [open, close] de sequência ANSI. */
type AnsiPair = readonly [string, string];

/** Mapa completo de cores e estilos ANSI. */
export const ANSI = Object.freeze({
  // Estilos
  reset:         ['\x1B[0m',   '\x1B[0m']  as AnsiPair,
  bold:          ['\x1B[1m',   '\x1B[22m'] as AnsiPair,
  dim:           ['\x1B[2m',   '\x1B[22m'] as AnsiPair,
  italic:        ['\x1B[3m',   '\x1B[23m'] as AnsiPair,
  underline:     ['\x1B[4m',   '\x1B[24m'] as AnsiPair,
  blink:         ['\x1B[5m',   '\x1B[25m'] as AnsiPair,
  inverse:       ['\x1B[7m',   '\x1B[27m'] as AnsiPair,
  hidden:        ['\x1B[8m',   '\x1B[28m'] as AnsiPair,
  strikethrough: ['\x1B[9m',   '\x1B[29m'] as AnsiPair,

  // Foreground
  black:         ['\x1B[30m',  '\x1B[39m'] as AnsiPair,
  red:           ['\x1B[31m',  '\x1B[39m'] as AnsiPair,
  green:         ['\x1B[32m',  '\x1B[39m'] as AnsiPair,
  yellow:        ['\x1B[33m',  '\x1B[39m'] as AnsiPair,
  blue:          ['\x1B[34m',  '\x1B[39m'] as AnsiPair,
  magenta:       ['\x1B[35m',  '\x1B[39m'] as AnsiPair,
  cyan:          ['\x1B[36m',  '\x1B[39m'] as AnsiPair,
  white:         ['\x1B[37m',  '\x1B[39m'] as AnsiPair,
  gray:          ['\x1B[90m',  '\x1B[39m'] as AnsiPair,
  grey:          ['\x1B[90m',  '\x1B[39m'] as AnsiPair,
  brightRed:     ['\x1B[91m',  '\x1B[39m'] as AnsiPair,
  brightGreen:   ['\x1B[92m',  '\x1B[39m'] as AnsiPair,
  brightYellow:  ['\x1B[93m',  '\x1B[39m'] as AnsiPair,
  brightBlue:    ['\x1B[94m',  '\x1B[39m'] as AnsiPair,
  brightMagenta: ['\x1B[95m',  '\x1B[39m'] as AnsiPair,
  brightCyan:    ['\x1B[96m',  '\x1B[39m'] as AnsiPair,
  brightWhite:   ['\x1B[97m',  '\x1B[39m'] as AnsiPair,

  // Background
  bgBlack:         ['\x1B[40m',  '\x1B[49m'] as AnsiPair,
  bgRed:           ['\x1B[41m',  '\x1B[49m'] as AnsiPair,
  bgGreen:         ['\x1B[42m',  '\x1B[49m'] as AnsiPair,
  bgYellow:        ['\x1B[43m',  '\x1B[49m'] as AnsiPair,
  bgBlue:          ['\x1B[44m',  '\x1B[49m'] as AnsiPair,
  bgMagenta:       ['\x1B[45m',  '\x1B[49m'] as AnsiPair,
  bgCyan:          ['\x1B[46m',  '\x1B[49m'] as AnsiPair,
  bgWhite:         ['\x1B[47m',  '\x1B[49m'] as AnsiPair,
  bgGray:          ['\x1B[100m', '\x1B[49m'] as AnsiPair,
  bgBrightRed:     ['\x1B[101m', '\x1B[49m'] as AnsiPair,
  bgBrightGreen:   ['\x1B[102m', '\x1B[49m'] as AnsiPair,
  bgBrightYellow:  ['\x1B[103m', '\x1B[49m'] as AnsiPair,
  bgBrightBlue:    ['\x1B[104m', '\x1B[49m'] as AnsiPair,
  bgBrightMagenta: ['\x1B[105m', '\x1B[49m'] as AnsiPair,
  bgBrightCyan:    ['\x1B[106m', '\x1B[49m'] as AnsiPair,
  bgBrightWhite:   ['\x1B[107m', '\x1B[49m'] as AnsiPair,
} as const);

export type AnsiColor = keyof typeof ANSI;

/** Retorna `true` se o terminal suporta cores ANSI. */
export function supportsColor(): boolean {
  if (process.env['NO_COLOR'] !== undefined) return false;
  if (process.env['FORCE_COLOR'] === '0')   return false;
  if (process.env['FORCE_COLOR'] != null)           return true;
  if (!process.stdout.isTTY)                return false;
  const term = process.env['TERM'] ?? '';
  if (term === 'dumb')                      return false;
  return true;
}

const COLOR_SUPPORT = supportsColor();

/** Aplica uma cor/estilo ANSI a um texto. */
export function colorize(text: string, color: AnsiColor): string {
  if (!COLOR_SUPPORT) return text;
  const pair = ANSI[color];
  return `${pair[0]}${text}${pair[1]}`;
}

/** Aplica múltiplas cores/estilos em cadeia. */
export function paint(text: string, ...colors: AnsiColor[]): string {
  if (!COLOR_SUPPORT) return text;
  let open  = '';
  let close = '';
  for (const c of colors) {
    open  += ANSI[c][0];
    close  = ANSI[c][1] + close;
  }
  return `${open}${text}${close}`;
}

/** Cria um colorizer pré-configurado para uma cor específica. */
export function colorizer(color: AnsiColor): (text: string) => string {
  return (text: string) => colorize(text, color);
}

/** Componentes de uma cor RGB. */
export interface RGB {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const RE_HEX_LONG  = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const RE_HEX_SHORT = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i;

/** Verifica se uma string é uma cor HEX válida (#RRGGBB ou #RGB). */
export function isHex(color: string): boolean {
  return RE_HEX_LONG.test(color) || RE_HEX_SHORT.test(color);
}

/** Converte uma string HEX em componentes RGB. */
export function hexToRgb(hex: string): RGB {
  let m = RE_HEX_LONG.exec(hex);
  if (m != null) {
    return {
      r: parseInt(m[1]!, 16),
      g: parseInt(m[2]!, 16),
      b: parseInt(m[3]!, 16),
    };
  }
  m = RE_HEX_SHORT.exec(hex);
  if (m != null) {
    return {
      r: parseInt(m[1]! + m[1]!, 16),
      g: parseInt(m[2]! + m[2]!, 16),
      b: parseInt(m[3]! + m[3]!, 16),
    };
  }
  throw new TypeError(`hexToRgb: invalid hex color "${hex}"`);
}

/** Converte componentes RGB em string HEX. */
export function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
}

/** Converte componentes RGB em sequência ANSI de cor real (24-bit). */
export function rgbToAnsi(r: number, g: number, b: number): string {
  return `\x1B[38;2;${r};${g};${b}m`;
}

/** Converte componentes RGB em sequência ANSI de cor de fundo real (24-bit). */
export function rgbToAnsiBg(r: number, g: number, b: number): string {
  return `\x1B[48;2;${r};${g};${b}m`;
}

/** Aplica cor RGB real (24-bit) a um texto. */
export function colorizeRgb(text: string, r: number, g: number, b: number): string {
  if (!COLOR_SUPPORT) return text;
  return `${rgbToAnsi(r, g, b)}${text}${ANSI.reset[1]}`;
}

/** Gera `n` strings HEX de comprimento `length` usando crypto. */
export function generateHex(n = 1, length = 6): string[] {
  const result: string[] = [];
  for (let i = 0; i < n; i++) {
    const bytes = randomBytes(Math.ceil(length / 2));
    result.push('#' + bytes.toString('hex').slice(0, length).toUpperCase());
  }
  return result;
}

/** Gera `n` cores RGB aleatórias. */
export function generateRgb(n = 1): RGB[] {
  const result: RGB[] = [];
  for (let i = 0; i < n; i++) {
    const bytes = randomBytes(3);
    result.push({ r: bytes[0]!, g: bytes[1]!, b: bytes[2]! });
  }
  return result;
}

/** Exibe texto colorido no console. */
export function echo(text: string, color: AnsiColor = 'white'): string {
  const colored = colorize(text, color);
  process.stdout.write(colored + '\n');
  return colored;
}

/** Exibe um erro colorido em `stderr`. */
export function echoError(text: string): void {
  process.stderr.write(colorize(text, 'red') + '\n');
}

/** Exibe texto em negrito + cor. */
export function echoTitle(text: string, color: AnsiColor = 'brightWhite'): string {
  const colored = paint(text, 'bold', color);
  process.stdout.write(colored + '\n');
  return colored;
}

/** Opções para gradiente de texto. */
export interface GradientOptions {
  readonly from: RGB;
  readonly to:   RGB;
}

/** Aplica um gradiente de cor de `from` até `to` ao longo do texto. */
export function gradient(text: string, opts: GradientOptions): string {
  if (!COLOR_SUPPORT) return text;
  const chars = Array.from(text);
  return chars.map((char, i) => {
    const t = chars.length <= 1 ? 0 : i / (chars.length - 1);
    const r = Math.round(opts.from.r + (opts.to.r - opts.from.r) * t);
    const g = Math.round(opts.from.g + (opts.to.g - opts.from.g) * t);
    const b = Math.round(opts.from.b + (opts.to.b - opts.from.b) * t);
    return `${rgbToAnsi(r, g, b)}${char}`;
  }).join('') + ANSI.reset[0];
}
