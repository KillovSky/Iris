type Empty = '' | 0 | false | null | undefined;

/** Como `a || b`, mas explícito: vazio, zero, NaN, false, null e undefined usam o padrão. */
export function orElse<V, F>(value: V, fallback: F): Exclude<V, Empty> | F {
  const empty = value == null || value === '' || value === 0 || value === false || Number.isNaN(value);
  return empty ? fallback : (value as Exclude<V, Empty>);
}
