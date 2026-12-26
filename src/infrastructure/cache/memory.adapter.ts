// Implementação in-memory de cache com política LRU e TTL.

import type {
  ICache,
  ICacheProvider,
  CacheSetOptions,
  CacheStats,
  CacheProviderOptions,
} from '../../contracts/cache.js';

/** Entrada armazenada internamente com metadados de expiração. */
interface CacheEntry<V> {
  readonly value: V;
  /** Timestamp de expiração em ms. */
  readonly expiresAt: number;
}

/**
 * Cache LRU em memória com TTL por entrada.
 * @template V - Tipo do valor (padrão: unknown)
 */
export class MemoryCache<V = unknown> implements ICache<V> {
  readonly #max: number;
  readonly #defaultTtlMs: number;
  /** O Map é o coração do LRU - preserva ordem de inserção. */
  readonly #store = new Map<string, CacheEntry<V>>();

  #hits   = 0;
  #misses = 0;

  constructor(opts: CacheProviderOptions = {}) {
    this.#max           = opts.maxSize      ?? 500;
    this.#defaultTtlMs  = opts.defaultTtlMs ?? Infinity;
  }

  // ICache

  get(key: string): V | undefined {
    const entry = this.#store.get(key);

    if (entry == null) {
      this.#misses++;
      return undefined;
    }

    // Entrada expirada - lazy eviction
    if (Date.now() > entry.expiresAt) {
      this.#store.delete(key);
      this.#misses++;
      return undefined;
    }

    // Move para o final do Map (LRU touch) - O(1)
    this.#store.delete(key);
    this.#store.set(key, entry);

    this.#hits++;
    return entry.value;
  }

  set(key: string, value: V, opts?: CacheSetOptions): void {
    const ttlMs     = opts?.ttlMs ?? this.#defaultTtlMs;
    const expiresAt = ttlMs === Infinity ? Infinity : Date.now() + ttlMs;

    // Se já existe, remove primeiro para re-inserir no final (LRU touch)
    if (this.#store.has(key)) {
      this.#store.delete(key);
    }

    // Eviction LRU: remove o elemento mais antigo (primeiro do Map)
    if (this.#store.size >= this.#max) {
      const lruKey = this.#store.keys().next().value;
      if (lruKey !== undefined) this.#store.delete(lruKey);
    }

    this.#store.set(key, { value, expiresAt });
  }

  delete(key: string): boolean {
    return this.#store.delete(key);
  }

  has(key: string): boolean {
    const entry = this.#store.get(key);
    if (entry == null) return false;
    if (Date.now() > entry.expiresAt) {
      this.#store.delete(key);
      return false;
    }
    return true;
  }

  clear(): void {
    this.#store.clear();
  }

  /** Remove entradas expiradas do store. */
  pruneExpired(): number {
    const now = Date.now();
    let removed = 0;
    for (const [key, entry] of this.#store) {
      if (now > entry.expiresAt) {
        this.#store.delete(key);
        removed++;
      }
    }
    return removed;
  }

  get size(): number {
    return this.#store.size;
  }

  stats(): CacheStats {
    const total = this.#hits + this.#misses;
    return {
      size:    this.size,
      hits:    this.#hits,
      misses:  this.#misses,
      hitRate: total === 0 ? 0 : this.#hits / total,
    };
  }

  resetStats(): void {
    this.#hits   = 0;
    this.#misses = 0;
  }
}

/** Factory de instâncias de `MemoryCache`. */
export class MemoryCacheProvider implements ICacheProvider {
  create<T>(opts?: CacheProviderOptions): ICache<T> {
    return new MemoryCache<T>(opts);
  }
}
