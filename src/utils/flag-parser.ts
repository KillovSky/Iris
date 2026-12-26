// Leitura de flags de comando no formato `-flag` e `-flag valor com espaços`.

export interface ParsedFlags {
  /** Flags sem valor encontradas (em minúsculas, com o `-`). */
  readonly flags:  ReadonlySet<string>;
  /** Flags com valor e o texto que as segue, até a próxima flag. */
  readonly values: ReadonlyMap<string, string>;
  /** Argumentos soltos, na ordem original. */
  readonly rest:   readonly string[];
}

const FLAG_RE = /^--?[a-zA-ZÀ-ÿ][\wÀ-ÿ-]*$/;

/** Separa flags de argumentos. */
export function parseFlags(
  args:        readonly string[],
  valueFlags:  readonly string[] = [],
  aliases:     Readonly<Record<string, string>> = {},
): ParsedFlags {
  const flags  = new Set<string>();
  const values = new Map<string, string>();
  const rest: string[] = [];
  const canonical = (token: string): string => {
    const lower = token.toLowerCase();
    return aliases[lower] ?? lower;
  };
  const takesValue = new Set(valueFlags.map(canonical));

  for (let i = 0; i < args.length; i++) {
    const token = args[i] ?? '';
    if (!FLAG_RE.test(token)) { rest.push(token); continue; }

    const name = canonical(token);
    if (!takesValue.has(name)) { flags.add(name); continue; }

    const parts: string[] = [];
    while (i + 1 < args.length && !FLAG_RE.test(args[i + 1] ?? '')) { parts.push(args[i + 1] ?? ''); i++; }
    values.set(name, parts.join(' ').trim());
  }
  return { flags, values, rest };
}
