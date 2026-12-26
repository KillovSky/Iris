// Leitura dos argumentos do `!chat` / `!ia` / `!imagine`.

export type ChatMode = 'local' | 'cleverbot' | 'simsimi' | 'gpt' | 'tts' | 'imagine' | 'gpt+imagine';

export interface ChatRequest {
  readonly mode:      ChatMode;
  readonly text:      string;
  readonly lang?:     string;
  readonly clear:     boolean;
  readonly status:    boolean;
  readonly help:      boolean;
  readonly width?:    number;
  readonly height?:   number;
  readonly seed?:     number;
  readonly negative?: string;
  readonly sticker:   boolean;
  readonly via?:      string;
}

const GPT       = new Set(['-gpt', '-ia', '-ai']);
const IMAGE     = new Set(['-imagine', '-image', '-img', '-imagem']);
const TTS       = new Set(['-tts', '-voz']);
const KNOWN     = new Set([
  ...GPT, ...IMAGE, ...TTS, '-cleverbot', '-simsimi', '-clear', '-limpar', '-stats', '-status', '-lang', '-size', '-tamanho',
  '-seed', '-neg', '-negativo', '-sticker', '-fig', '-via', '--help',
]);

/** Aliases que já escolhem o modo (`!ia`, `!imagine`...), sem precisar de flag. */
const BY_COMMAND: Readonly<Record<string, ChatMode>> = {
  ia: 'gpt', gpt: 'gpt', ai: 'gpt', imagine: 'imagine', simsimi: 'simsimi', cleverbot: 'cleverbot',
};

/** `512x768` ou só `768` (quadrado). */
export function parseSize(value: string | undefined): { width: number; height: number } | null {
  const m = /^(\d{2,4})(?:x(\d{2,4}))?$/i.exec(value ?? '');
  if (m == null) return null;
  const width  = Number(m[1]);
  const height = Number(m[2] ?? m[1]);
  return width >= 64 && height >= 64 && width <= 4096 && height <= 4096 ? { width, height } : null;
}

export function parseChatArgs(args: readonly string[], command = ''): ChatRequest {
  const lower = args.map((a) => a.toLowerCase());
  const gpt = lower.some((a) => GPT.has(a));
  const img = lower.some((a) => IMAGE.has(a));
  const byCommand = BY_COMMAND[command.toLowerCase().replace(/^[!/]/, '')];

  let mode: ChatMode = 'local';
  if ((gpt || byCommand === 'gpt') && (img || byCommand === 'imagine')) mode = 'gpt+imagine';
  else if (gpt || byCommand === 'gpt') mode = img ? 'gpt+imagine' : 'gpt';
  else if (img || byCommand === 'imagine') mode = 'imagine';
  else if (lower.includes('-cleverbot') || byCommand === 'cleverbot') mode = 'cleverbot';
  else if (lower.includes('-simsimi') || byCommand === 'simsimi') mode = 'simsimi';
  else if (lower.some((a) => TTS.has(a))) mode = 'tts';

  let lang: string | undefined;
  let size: { width: number; height: number } | null = null;
  let seed: number | undefined;
  let negative: string | undefined;
  let via: string | undefined;
  const words: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const token = lower[i] ?? '';
    const next  = args[i + 1];
    if (token === '-lang' && next != null) { lang = next; i++; }
    else if ((token === '-size' || token === '-tamanho') && parseSize(next) != null) { size = parseSize(next); i++; }
    else if (token === '-seed' && /^\d+$/.test(next ?? '')) { seed = Number(next); i++; }
    else if (token === '-via' && next != null) { via = next.toLowerCase(); i++; }
    else if (token === '-neg' || token === '-negativo') {
      const taken: string[] = [];
      while (i + 1 < args.length && !KNOWN.has((lower[i + 1] ?? '').toLowerCase())) { taken.push(args[i + 1] ?? ''); i++; }
      if (taken.length > 0) negative = taken.join(' ');
    }
    else if (KNOWN.has(token)) continue;
    else words.push(args[i] ?? '');
  }

  return {
    mode,
    text: words.join(' ').trim(),
    ...(lang != null ? { lang } : {}),
    clear:   lower.includes('-clear') || lower.includes('-limpar'),
    status:  lower.includes('-status') || lower.includes('-stats'),
    help:    lower.includes('--help'),
    ...(size != null ? { width: size.width, height: size.height } : {}),
    ...(seed != null ? { seed } : {}),
    ...(negative != null ? { negative } : {}),
    sticker: lower.includes('-sticker') || lower.includes('-fig'),
    ...(via != null ? { via } : {}),
  };
}

/** Divide um texto longo em partes de até `max` caracteres, preferindo quebrar em parágrafos e linhas. */
export function splitMessage(text: string, max = 3500): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const cut = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('\n'), window.lastIndexOf('. '));
    const at = cut > max * 0.4 ? cut + 1 : max;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest !== '') parts.push(rest);
  return parts;
}
