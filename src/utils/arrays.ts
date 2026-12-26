// Utilitários de array da Íris.

import { randomBytes } from 'node:crypto';

/** Embaralha um array usando Fisher-Yates com `crypto.randomBytes`. */
export function shuffle<T>(arr: readonly T[]): T[] {
  const result = [...arr];
  const bytes  = randomBytes(result.length);
  for (let i = result.length - 1; i > 0; i--) {
    const j = bytes[i]! % (i + 1);
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/** Retorna um elemento aleatório de um array. */
export function randomElement<T>(arr: readonly T[]): T | undefined {
  if (arr.length === 0) return undefined;
  const bytes = randomBytes(4);
  const idx   = ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0;
  return arr[idx % arr.length];
}

/** Retorna `n` elementos aleatórios únicos de um array (amostragem sem reposição). */
export function randomSample<T>(arr: readonly T[], n: number): T[] {
  if (n >= arr.length) return shuffle(arr);
  return shuffle(arr).slice(0, n);
}

/** Converte qualquer valor em um array. */
export function toArray<T>(value: T | T[] | Record<string, unknown>): T[] {
  if (Array.isArray(value)) return [...value] as T[];
  if (value !== null && typeof value === 'object') return Object.keys(value) as unknown as T[];
  if (typeof value === 'number' && Number.isFinite(value)) return [value];
  return [value] as T[];
}

/** Cria um array de inteiros de `start` a `end` (inclusivo). */
export function range(start: number, end: number, step = 1): number[] {
  const result: number[] = [];
  for (let i = start; step > 0 ? i <= end : i >= end; i += step) result.push(i);
  return result;
}

/** Divide um array em chunks de tamanho `size`. */
export function chunk<T>(arr: readonly T[], size: number): T[][] {
  if (size <= 0) throw new RangeError('chunk: size must be > 0');
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    result.push(arr.slice(i, i + size));
  }
  return result;
}

/** Remove duplicatas de um array, mantendo a primeira ocorrência. */
export function unique<T>(arr: readonly T[], keyFn?: (item: T) => unknown): T[] {
  const seen = new Set<unknown>();
  return arr.filter((item) => {
    const key = keyFn != null ? keyFn(item) : item;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Achata um array de arrays em um único nível. */
export function flatten<T>(arr: readonly (T | T[])[]): T[] {
  return arr.flat() as T[];
}

/** Agrupa elementos de um array por uma chave derivada via `keyFn`. */
export function groupBy<T, K extends string | number>(
  arr:   readonly T[],
  keyFn: (item: T) => K,
): Record<K, T[]> {
  const result = {} as Record<K, T[]>;
  for (const item of arr) {
    const key = keyFn(item);
    (result[key] ??= []).push(item);
  }
  return result;
}

/** Retorna a diferença entre dois arrays (elementos em `a` que não estão em `b`). */
export function difference<T>(a: readonly T[], b: readonly T[]): T[] {
  const set = new Set(b);
  return a.filter((x) => !set.has(x));
}

/** Retorna a interseção de dois arrays. */
export function intersection<T>(a: readonly T[], b: readonly T[]): T[] {
  const set = new Set(b);
  return a.filter((x) => set.has(x));
}

/** Retorna a união de dois arrays (sem duplicatas). */
export function union<T>(a: readonly T[], b: readonly T[]): T[] {
  return unique([...a, ...b]);
}

/** Ordena um array por uma chave numérica ou string. */
export function sortBy<T>(
  arr:       readonly T[],
  keyFn:     (item: T) => number | string,
  direction: 'asc' | 'desc' = 'asc',
): T[] {
  const factor = direction === 'asc' ? 1 : -1;
  return [...arr].sort((a, b) => {
    const ka = keyFn(a);
    const kb = keyFn(b);
    if (typeof ka === 'number' && typeof kb === 'number') return (ka - kb) * factor;
    return String(ka).localeCompare(String(kb)) * factor;
  });
}

/** Cria um objeto indexado a partir de um array. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export function indexedList<T extends { id?: string | number; name?: string }>(
  items: readonly T[],
): Record<number, { id: unknown; name: string }> {
  const result: Record<number, { id: unknown; name: string }> = {};
  items.forEach((item, idx) => {
    result[idx] = { id: item.id ?? idx, name: item.name ?? 'unknown' };
  });
  return result;
}

/** Retorna o último elemento de um array, ou `undefined` se vazio. */
export function last<T>(arr: readonly T[]): T | undefined {
  return arr[arr.length - 1];
}

/** Zipa dois arrays em pares. */
export function zip<A, B>(a: readonly A[], b: readonly B[]): [A, B][] {
  const len = Math.min(a.length, b.length);
  return Array.from({ length: len }, (_, i) => [a[i]!, b[i]!]);
}
