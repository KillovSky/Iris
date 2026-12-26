// Utilitário de validação e tipagem de configurações.

/** Extrai apenas chaves cujo valor é do tipo primitivo ou array primitivo. */
type Defaults<T> = {
  [K in keyof T]: T[K];
};

/** Resultado da validação - o config parseado + erros encontrados. */
export interface ParseResult<T> {
  readonly config: T;
  /** Chaves com tipo incorreto (foi aplicado o default). */
  readonly typeErrors: string[];
  /** Chaves no raw que não existem no schema (ignoradas). */
  readonly unknownKeys: string[];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Clonagem profunda de plain objects/arrays sem dependências. */
function deepClone<T>(value: T): T {
  if (Array.isArray(value)) return value.map(deepClone) as unknown as T;
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value)) {
      out[k] = deepClone((value as Record<string, unknown>)[k]);
    }
    return out as T;
  }
  return value;
}

/** Deep merge: aplica sobreposições de `src` sobre `target`. */
function deepMerge(
  target:  Record<string, unknown>,
  src:     Partial<Record<string, unknown>>,
  errors:  string[],
  prefix:  string,
): Record<string, unknown> {
  const result = deepClone(target);

  for (const key of Object.keys(src)) {
    const tv  = target[key];
    const sv  = src[key];
    const kp  = prefix !== "" ? `${prefix}.${key}` : key;

    if (!(key in target)) continue; // Chave desconhecida - ignorada aqui

    if (isPlainObject(tv) && isPlainObject(sv)) {
      result[key] = deepMerge(
        tv,
        sv,
        errors,
        kp,
      );
    } else if (sv !== undefined) {
      const expectedType = Array.isArray(tv) ? 'array' : typeof tv;
      const actualType   = Array.isArray(sv) ? 'array' : typeof sv;

      if (expectedType !== 'undefined' && expectedType !== actualType) {
        errors.push(`${kp}: expected ${expectedType}, got ${actualType}`);
        // Mantém o default - não substitui com tipo errado
      } else {
        result[key] = sv;
      }
    }
  }

  return result;
}

/** Parseia e valida `raw` contra um schema de defaults fortemente tipado. */
export function parseConfig<T extends object>(
  raw:      Readonly<Record<string, unknown>>,
  defaults: Defaults<T>,
): ParseResult<T> {
  const typeErrors:  string[] = [];
  const unknownKeys: string[] = [];

  // Detecta chaves desconhecidas
  for (const k of Object.keys(raw)) {
    if (!(k in defaults)) unknownKeys.push(k);
  }

  const config = deepMerge(
    defaults,
    raw,
    typeErrors,
    '',
  ) as T;

  return { config, typeErrors, unknownKeys };
}

/** Versão estrita de `parseConfig` que lança `TypeError` se houver erros de tipo. */
export function parseConfigStrict<T extends object>(
  raw:      Readonly<Record<string, unknown>>,
  defaults: Defaults<T>,
  label?:   string,
): T {
  const { config, typeErrors } = parseConfig<T>(raw, defaults);

  if (typeErrors.length > 0) {
    const ctx = label != null ? ` [${label}]` : '';
    throw new TypeError(
      `Config validation failed${ctx}:\n  ${typeErrors.join('\n  ')}`,
    );
  }

  return config;
}
