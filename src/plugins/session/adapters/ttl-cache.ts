// Cache em memória com expiração e limite de tamanho.

interface Entry<V> {
  value:     V;
  expiresAt: number;
}

export interface TtlCacheOptions {
  /** Tempo de vida de cada entrada, em milissegundos. */
  ttlMs:      number;
  /** Máximo de entradas guardadas ao mesmo tempo. */
  maxEntries: number;
}

export class TtlCache<V = unknown> {
  readonly #items = new Map<string, Entry<V>>();
  readonly #ttlMs:      number;
  readonly #maxEntries: number;

  constructor(opts: TtlCacheOptions) {
    this.#ttlMs      = opts.ttlMs;
    this.#maxEntries = opts.maxEntries;
  }

  get size(): number { return this.#items.size; }

  get(key: string): V | undefined {
    const entry = this.#items.get(key);
    if (entry == null) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.#items.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: V): void {
    // Reinserir move a chave para o fim, mantendo a ordem de "mais recente".
    this.#items.delete(key);
    this.#items.set(key, { value, expiresAt: Date.now() + this.#ttlMs });
    while (this.#items.size > this.#maxEntries) {
      const oldest = this.#items.keys().next().value;
      if (oldest === undefined) break;
      this.#items.delete(oldest);
    }
  }

  del(key: string): void {
    this.#items.delete(key);
  }

  flushAll(): void {
    this.#items.clear();
  }
}
