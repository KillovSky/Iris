// Contrato do sistema de cache tipado.

/** Opções de escrita no cache. */
export interface CacheSetOptions {
  /** TTL em milissegundos. */
  readonly ttlMs?: number;
}

/** Métricas de performance do cache. */
export interface CacheStats {
  readonly size: number;
  readonly hits: number;
  readonly misses: number;
  /** Taxa de acerto entre 0 e 1. */
  readonly hitRate: number;
}

/** Cache tipado por chave string → valor genérico. */
export interface ICache<T = unknown> {
  get(key: string): T | undefined;
  set(key: string, value: T, opts?: CacheSetOptions): void;
  has(key: string): boolean;
  delete(key: string): boolean;
  clear(): void;
  get size(): number;
  stats(): CacheStats;
}

/** Opções de criação de uma instância de cache. */
export interface CacheProviderOptions {
  /** Capacidade máxima de entradas. */
  readonly maxSize?: number;
  /** TTL padrão em ms para todas as entradas. */
  readonly defaultTtlMs?: number;
}

/** Factory de caches - cada chamada retorna uma instância isolada. */
export interface ICacheProvider {
  create<T>(opts?: CacheProviderOptions): ICache<T>;
}