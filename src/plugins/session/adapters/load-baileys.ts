// Carregamento dinâmico e tolerante do pacote Baileys.

/** Specifiers tentados em ordem - o primeiro que resolver "vence" e fica em cache. */
const BAILEYS_SPECIFIERS = ['baileys', '@whiskeysockets/baileys'] as const;

let cachedModule: unknown | null = null;
let cachedSpecifier: string | null = null;

/**
 * Importa o módulo Baileys instalado, tentando `baileys` (nome atual no npm) e depois
 * `@whiskeysockets/baileys` (nome legado, mantido por compatibilidade).
 */
export async function loadBaileys<T = Record<string, unknown>>(): Promise<T> {
  if (cachedModule != null) return cachedModule as T;

  const errors: string[] = [];
  for (const specifier of BAILEYS_SPECIFIERS) {
    try {
      const mod: unknown = await import(specifier);
      cachedModule    = mod;
      cachedSpecifier = specifier;
      return mod as T;
    } catch (err) {
      errors.push(`[${specifier}] ${String(err)}`);
    }
  }

  throw new Error(
    'Baileys não encontrado. Instale com "npm install baileys" ' +
    '(ou "npm install @whiskeysockets/baileys" para a versão legada).\n' +
    errors.join('\n'),
  );
}

/** Specifier que efetivamente resolveu - útil para diagnóstico/telemetria. */
export function resolvedBaileysSpecifier(): string | null {
  return cachedSpecifier;
}

/** Limpa o cache - uso exclusivo de testes. */
export function _resetBaileysCacheForTests(): void {
  cachedModule    = null;
  cachedSpecifier = null;
}
