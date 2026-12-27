/** Converte um valor desconhecido em texto sem produzir "[object Object]". */
export function stringify(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.toString();
  if (typeof value === 'object' && value !== null) return JSON.stringify(value);
  return String(value);
}
