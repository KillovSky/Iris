// Utilitários de objetos da Íris.

/** Merge profundo de dois objetos, sem mutar os originais. */
export function deepMerge<T extends Record<string, unknown>>(
  target: T,
  source: Partial<T>,
  visited = new WeakSet(),
): T {
  const result = { ...target };

  for (const key of Object.keys(source) as (keyof T)[]) {
    const sv = source[key];
    const tv = target[key];

    if (
      sv !== null && typeof sv === 'object' && !Array.isArray(sv) &&
      tv !== null && typeof tv === 'object' && !Array.isArray(tv) &&
      !visited.has(sv)
    ) {
      visited.add(sv);
      result[key] = deepMerge(
        tv as Record<string, unknown>,
        sv as Partial<Record<string, unknown>>,
        visited,
      ) as T[keyof T];
    } else if (sv !== undefined) {
      result[key] = sv as T[keyof T];
    }
  }

  return result;
}

/** Clone profundo de um objeto, sem referências compartilhadas. */
export function deepClone<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date)    return new Date(value.getTime()) as unknown as T;
  if (value instanceof RegExp)  return new RegExp(value.source, value.flags) as unknown as T;
  if (value instanceof Map)     return new Map([...value].map(([k, v]) => [deepClone(k), deepClone(v)])) as unknown as T;
  if (value instanceof Set)     return new Set([...value].map(deepClone)) as unknown as T;
  if (Array.isArray(value))     return value.map(deepClone) as unknown as T;

  const obj = {} as Record<string, unknown>;
  for (const k of Object.keys(value)) {
    obj[k] = deepClone((value as Record<string, unknown>)[k]);
  }
  return obj as T;
}

/** Opções para `findProperty`. */
export interface FindPropertyOptions {
  /** Chaves a buscar. */
  readonly keys:      string[];
  /** Tipos de valor permitidos (ex: ['string', 'number']). */
  readonly types:     string[];
  /** Chaves a ignorar. */
  readonly ignore?:   string[];
  /** Profundidade máxima de busca. */
  readonly maxDepth?: number;
}

function locateObjectKey(
  obj:     Record<string, unknown>,
  opts:    FindPropertyOptions,
  depth:   number,
  visited: WeakSet<object>,
): unknown {
  if (depth > (opts.maxDepth ?? 50) || visited.has(obj)) return undefined;
  visited.add(obj);
  const ignore = opts.ignore ?? [];

  for (const prop of Object.keys(obj)) {
    if (ignore.includes(prop)) continue;
    const val = obj[prop];

    if (opts.keys.includes(prop) && opts.types.includes(typeof val)) return val;

    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      const found = locateObjectKey(val as Record<string, unknown>, opts, depth + 1, visited);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/** Localiza recursivamente o valor de uma chave em um objeto aninhado. */
export function findProperty(obj: Record<string, unknown>, opts: FindPropertyOptions): unknown {
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (typeof obj !== 'object' || obj === null) return undefined;
  return locateObjectKey(obj, opts, 0, new WeakSet());
}

/** Substitui todas as ocorrências de `find` por `replace` em strings dentro de um objeto. */
export function replaceInAll<T extends Record<string, unknown>>(
  obj:     T,
  find:    string | RegExp,
  replace: string,
): T {
  const pattern = typeof find === 'string'
    ? new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
    : new RegExp(find.source, find.flags.includes('g') ? find.flags : `${find.flags}g`);

  function recurse(value: unknown): unknown {
    if (typeof value === 'string') return value.replace(pattern, replace);
    if (Array.isArray(value))      return value.map(recurse);
    if (value !== null && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(value)) {
        out[k] = recurse((value as Record<string, unknown>)[k]);
      }
      return out;
    }
    return value;
  }

  return recurse(obj) as T;
}

/** Obtém a patente/rank correspondente a um nível numérico. */
export function getPatent<T>(level: number, patents: Record<string | number, T>): T {
  const clamped = Math.min(Math.max(0, level), 500);
  const keys    = Object.keys(patents)
    .map(Number)
    .filter((n) => !isNaN(n))
    .sort((a, b) => a - b);

  const key = keys.find((n) => clamped <= n) ?? keys[keys.length - 1] ?? 0;
  return patents[key]!;
}

/** Substitui marcadores `{{chave.sub}}` em um valor usando um objeto de dados. */
export function replaceTemplate(template: string, data: Record<string, unknown>): string {
  return template.replace(/\{\{([^}]+)\}\}/g, (_, path: string) => {
    const keys   = path.trim().split('.');
    let   value: unknown = data;
    for (const key of keys) {
      if (value === null || typeof value !== 'object') return '?';
      value = (value as Record<string, unknown>)[key];
    }
    // eslint-disable-next-line @typescript-eslint/no-base-to-string
    return value != null ? String(value.toString()) : '?';
  });
}

/** Verifica se uma URL está acessível (retorna código < 400). */
export async function urlExists(url: string, timeoutMs = 10_000): Promise<boolean> {
  if (typeof url !== 'string' || !url.startsWith('http')) return false;
  try {
    const ctrl = new AbortController();
    const tid  = setTimeout(() => { ctrl.abort(); }, timeoutMs);
    const res  = await fetch(url, { method: 'HEAD', signal: ctrl.signal });
    clearTimeout(tid);
    return res.status < 400;
  } catch {
    return false;
  }
}

/** Busca o conteúdo de uma URL como Buffer. */
export async function fetchBuffer(url: string, timeoutMs = 30_000): Promise<Buffer> {
  const ctrl = new AbortController();
  const tid  = setTimeout(() => { ctrl.abort(); }, timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
  } finally {
    clearTimeout(tid);
  }
}

/** Pausa a execução por `ms` milissegundos. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

/** Cria um objeto indexado por número a partir de uma lista de entidades. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export function createList<T extends { id?: string | number; name?: string }>(
  items: readonly T[],
): Record<number, { id: unknown; name: string }> {
  const result: Record<number, { id: unknown; name: string }> = {};
  items.forEach((item, idx) => {
    result[idx] = { id: item.id ?? idx, name: item.name ?? 'unknown' };
  });
  return result;
}

/** Verifica se um objeto é um plain object (não array, não null, não classe). */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

/** Achata um objeto aninhado em pares chave-valor com notação de ponto. */
export function flattenObject(
  obj:    Record<string, unknown>,
  prefix = '',
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix !== "" ? `${prefix}.${key}` : key;
    if (isPlainObject(value)) {
      Object.assign(result, flattenObject(value, full));
    } else {
      result[full] = value;
    }
  }
  return result;
}

/** Omite chaves de um objeto. */
export function omit<T extends Record<string, unknown>, K extends keyof T>(
  obj:  T,
  keys: readonly K[],
): Omit<T, K> {
  const result = { ...obj };
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  for (const k of keys) delete result[k];
  return result;
}

/** Seleciona apenas as chaves especificadas de um objeto. */
export function pick<T extends Record<string, unknown>, K extends keyof T>(
  obj:  T,
  keys: readonly K[],
): Pick<T, K> {
  const result = {} as Pick<T, K>;
  for (const k of keys) {
    if (k in obj) result[k] = obj[k];
  }
  return result;
}
