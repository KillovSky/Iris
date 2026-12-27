// Resolução inteligente de entrada para comandos da Íris.

import type { CommandContext } from '../modules/commands/contracts.js';

export interface TextSource {
  /** Texto resolvido (pode estar vazio). */
  text:   string;
  /** De onde veio o texto. */
  origin: 'args' | 'quoted-body' | 'quoted-caption' | 'empty';
}

/** Extrai texto de argumentos OU do corpo/legenda da mensagem citada. */
export function extractText(ctx: CommandContext, skipArgs = 0): TextSource {
  const argText = ctx.args.slice(skipArgs).join(' ').trim();
  if (argText !== "") return { text: argText, origin: 'args' };

  const quoted = ctx.message.quotedMessage;
  if (quoted != null) {
    const body = (quoted.body ?? '').trim();
    if (body !== "") return { text: body, origin: 'quoted-body' };

    // Caption de mídia (imagem com legenda, documento com descrição, etc.)
    const raw = quoted.raw as Record<string, unknown> | undefined;
    const caption = findCaption(raw);
    if (caption !== "") return { text: caption, origin: 'quoted-caption' };
  }

  return { text: '', origin: 'empty' };
}

/** Busca caption recursivamente em um objeto raw do Baileys. */
function findCaption(raw: unknown): string {
  if (!Boolean(raw) || typeof raw !== 'object') return '';
  const obj = raw as Record<string, unknown>;
  for (const key of ['caption', 'text', 'description', 'fileName']) {
    if (typeof obj[key] === 'string' && (obj[key]).trim() !== '') {
      return (obj[key]).trim();
    }
  }
  for (const val of Object.values(obj)) {
    if (Boolean(val) && typeof val === 'object') {
      const found = findCaption(val);
      if (found !== "") return found;
    }
  }
  return '';
}

/** Extrai flags boolean e flags com valor de um array de args. */
export interface ParsedFlags {
  flags:   Set<string>;
  options: Map<string, string>;
  rest:    string[];
}

export function parseFlags(args: readonly string[], withValue: string[] = []): ParsedFlags {
  const flags   = new Set<string>();
  const options = new Map<string, string>();
  const rest:   string[] = [];
  const valueSet = new Set(withValue.map((k) => k.replace(/^-+/, '')));

  let i = 0;
  while (i < args.length) {
    const a = args[i]!;
    if (a.startsWith('-')) {
      const key = a.replace(/^-+/, '').toLowerCase();
      if (valueSet.has(key) && i + 1 < args.length) {
        options.set(key, args[++i]!);
      } else {
        flags.add(key);
      }
    } else {
      rest.push(a);
    }
    i++;
  }
  return { flags, options, rest };
}

/** Mapa de aliases amigáveis para códigos ISO de idioma. */
export const LANG_ALIASES: Record<string, string> = {
  // Português
  pt: 'pt', ptbr: 'pt', 'pt-br': 'pt', portugues: 'pt', português: 'pt',
  brasileiro: 'pt', br: 'pt',
  // Inglês
  en: 'en', ingles: 'en', inglês: 'en', english: 'en',
  // Espanhol
  es: 'es', espanhol: 'es', spanish: 'es',
  // Japonês
  ja: 'ja', japones: 'ja', japonês: 'ja', japanese: 'ja', jp: 'ja',
  // Coreano
  ko: 'ko', coreano: 'ko', korean: 'ko', kr: 'ko',
  // Francês
  fr: 'fr', frances: 'fr', francês: 'fr', french: 'fr',
  // Alemão
  de: 'de', alemao: 'de', alemão: 'de', german: 'de', deutsch: 'de',
  // Italiano
  it: 'it', italiano: 'it', italian: 'it',
  // Chinês
  zh: 'zh', chines: 'zh', chinês: 'zh', chinese: 'zh', mandarin: 'zh',
  // Russo
  ru: 'ru', russo: 'ru', russian: 'ru',
  // Árabe
  ar: 'ar', arabe: 'ar', árabe: 'ar', arabic: 'ar',
  // Hindi
  hi: 'hi', hindi: 'hi',
  // Turco
  tr: 'tr', turco: 'tr', turkish: 'tr',
  // Holandês
  nl: 'nl', holandes: 'nl', holandês: 'nl', dutch: 'nl',
  // Polonês
  pl: 'pl', polones: 'pl', polonês: 'pl', polish: 'pl',
  // Sueco
  sv: 'sv', sueco: 'sv', swedish: 'sv',
};

/** Resolve um alias de idioma para código ISO. */
export function resolveLanguage(alias: string): string | undefined {
  return LANG_ALIASES[alias.toLowerCase().replace(/[^a-záéíóúâêîôûãõçü-]/g, '')];
}

/** Gera uma dica de uso quando o input está vazio. */
export function usageTip(usage: string, tip?: string): string {
  const lines = [`🤔 *Como usar:* ${usage}`];
  if (tip != null) lines.push(`\n💡 *Dica:* ${tip}`);
  return lines.join('\n');
}

/** Extrai um número de args com fallback para um padrão. */
export function smartNumber(
  args:     readonly string[],
  fallback: number,
  min     = -Infinity,
  max     = Infinity,
): number {
  for (const a of args) {
    if (a.startsWith('-') && a.length > 1 && !/^-\d/.test(a)) continue;
    const n = Number(a);
    if (!isNaN(n) && isFinite(n)) {
      return Math.max(min, Math.min(max, n));
    }
  }
  return fallback;
}
