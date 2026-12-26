// Leitura do bloco `plugins["<id>"]` do config.json por plugins que precisam das suas opções.

type Plain = Record<string, unknown>;

const isPlain = (value: unknown): value is Plain => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reconstrói o objeto aninhado a partir de chaves com ponto (`a.b.c` → `{ a: { b: { c } } }`). */
export function unflatten(flat: Readonly<Plain>): Plain {
  const out: Plain = {};
  for (const [key, value] of Object.entries(flat)) {
    const path = key.split('.');
    let cursor = out;
    path.slice(0, -1).forEach((part) => {
      const next = cursor[part];
      if (!isPlain(next)) cursor[part] = {};
      cursor = cursor[part] as Plain;
    });
    const last = path[path.length - 1] ?? key;
    const previous = cursor[last];
    cursor[last] = isPlain(previous) && isPlain(value) ? merge(previous, value) : value;
  }
  return out;
}

/** Mescla objetos em profundidade; `over` vence. */
export function merge(base: Readonly<Plain>, over: Readonly<Plain>): Plain {
  const out: Plain = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const current = out[key];
    out[key] = isPlain(current) && isPlain(value) ? merge(current, value) : value;
  }
  return out;
}

/**
 * Opções do plugin: o bloco `plugins.<id>.*` do config, com `ctx.config` (se vier preenchido) por
 * cima.
 */
export function pluginSettings(
  ctx: { readonly config?: Readonly<Plain> | undefined; readonly rawConfig?: unknown },
  id: string,
): Plain {
  const prefix = `plugins.${id}.`;
  const raw = (ctx.rawConfig ?? {}) as { toObject?: () => Readonly<Plain> };
  const flat: Plain = {};
  if (typeof raw.toObject === 'function') {
    for (const [key, value] of Object.entries(raw.toObject())) {
      if (key.startsWith(prefix)) flat[key.slice(prefix.length)] = value;
    }
  }
  return merge(unflatten(flat), unflatten(ctx.config ?? {}));
}
