// Carregador de módulos com cache LRU, circuit breaker e deduplicação de imports.

import { pathToFileURL } from 'node:url';
import type { ICache } from '../../contracts/cache.js';
import type { ILogger } from '../../contracts/logger.js';
import type { CircuitBreaker } from './circuit-breaker.js';
import type { PathGuard } from './path-guard.js';

/** Qualquer exportação válida de módulo. */
export type ModuleExport = ((...args: unknown[]) => unknown) | Record<string, (...args: unknown[]) => unknown>;

/** Nomes canônicos de exportação, em ordem de prioridade. */
const CANONICAL_EXPORTS = Object.freeze([
  'handler',
  'execute',
  'run',
  'default',
] as const);

export class ModuleResolutionError extends Error {
  readonly code = 'ERR_MODULE_RESOLUTION';
  constructor(name: string, exports: string[]) {
    super(
      `Módulo "${name}" não exporta função válida. ` +
      `Esperado: [${CANONICAL_EXPORTS.join(', ')}]. Encontrado: [${exports.join(', ')}]`,
    );
    this.name = 'ModuleResolutionError';
  }
}

/** Regex compilado uma vez - reutilizado em todo hot path de sanitização. */
const UNSAFE_CHARS = /[^a-z0-9_\-]/gi;

/** Sanitiza e normaliza nomes de módulos para uso seguro em resolução de caminhos. */
export function sanitizeModuleName(name: unknown): { sanitized: string; original: string } {
  const original = typeof name === 'string' ? name : '';
  if (original.length === 0) return { sanitized: 'default', original };

  const sanitized = original
    .normalize('NFKC')
    .replace(UNSAFE_CHARS, '')
    .toLowerCase();

  return {
    sanitized: sanitized.length > 0 ? sanitized : 'default',
    original,
  };
}

/** Dependências injetáveis do ModuleLoader. */
export interface ModuleLoaderDeps {
  readonly cache: ICache<ModuleExport>;
  readonly logger: ILogger;
  readonly pathGuard: PathGuard;
  readonly circuitBreaker: CircuitBreaker;
}

/** Opções de comportamento do ModuleLoader. */
export interface ModuleLoaderOptions {
  /** Timeout de drain em ms antes de forçar encerramento. */
  drainTimeoutMs?: number;
}

/** Carregador de módulos production-grade. */
export class ModuleLoader {
  readonly #cache: ICache<ModuleExport>;
  readonly #logger: ILogger;
  readonly #pathGuard: PathGuard;
  readonly #breaker: CircuitBreaker;
  readonly #drainTimeoutMs: number;

  /** Mapa de caminho → Promise em andamento (deduplicação de imports). */
  readonly #pending = new Map<string, Promise<ModuleExport>>();
  /** Mapeamento de nome lógico → caminho absoluto (necessário para evict). */
  readonly #nameToPath = new Map<string, string>();

  constructor(deps: ModuleLoaderDeps, opts: ModuleLoaderOptions = {}) {
    this.#cache        = deps.cache;
    this.#logger       = deps.logger;
    this.#pathGuard    = deps.pathGuard;
    this.#breaker      = deps.circuitBreaker;
    this.#drainTimeoutMs = opts.drainTimeoutMs ?? 5_000;
  }

  // API Pública

  /** Carrega um módulo assincronamente com todas as proteções ativas. */
  async loadAsync(moduleName: string, modulePath: string): Promise<ModuleExport> {
    const absolutePath = await this.#pathGuard.joinResolved(modulePath);

    this.#breaker.guard(absolutePath);

    const cached = this.#cache.get(absolutePath);
    if (cached !== undefined) return cached;

    const pending = this.#pending.get(absolutePath);
    if (pending !== undefined) {
      this.#logger.debug(`Aguardando import em andamento: ${absolutePath}`);
      return pending;
    }

    const promise = this.#executeImport(absolutePath, moduleName);
    this.#pending.set(absolutePath, promise);

    try {
      return await promise;
    } finally {
      this.#pending.delete(absolutePath);
    }
  }

  /** Remove um módulo do cache e reseta seu circuito. */
  async evict(moduleName: string): Promise<boolean> {
    const path = this.#nameToPath.get(moduleName);
    if (path == null) return false;

    this.#cache.delete(path);
    this.#breaker.reset(path);
    this.#nameToPath.delete(moduleName);

    this.#logger.info(`Módulo ejetado do cache: ${moduleName}`);
    return true;
  }

  /** Remove todos os módulos do cache. */
  async evictAll(): Promise<void> {
    for (const path of this.#nameToPath.values()) {
      this.#breaker.reset(path);
    }
    this.#cache.clear();
    this.#nameToPath.clear();
    this.#logger.info('Cache de módulos limpo.');
  }

  /** Aguarda todos os imports em andamento antes de encerrar. */
  async drain(): Promise<void> {
    const pending = [...this.#pending.values()];
    if (pending.length === 0) return;

    this.#logger.info(`Aguardando ${pending.length} import(s) em andamento...`);

    let timerId: ReturnType<typeof setTimeout> | null = null;

    const timeout = new Promise<void>((resolve) => {
      timerId = setTimeout(resolve, this.#drainTimeoutMs);
    });

    try {
      await Promise.race([Promise.allSettled(pending), timeout]);
    } finally {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (timerId !== null) clearTimeout(timerId);
    }
  }

  // Privado

  async #executeImport(
    absolutePath: string,
    moduleName: string,
  ): Promise<ModuleExport> {
    try {
      // pathToFileURL garante compatibilidade com espaços e chars especiais
      const raw: unknown = await import(pathToFileURL(absolutePath).href);
      const mod = this.#extractModule(raw as Record<string, unknown>, moduleName);

      this.#cache.set(absolutePath, mod);
      this.#nameToPath.set(moduleName, absolutePath);
      this.#breaker.recordSuccess(absolutePath);

      return mod;
    } catch (err) {
      this.#breaker.recordFailure(absolutePath);
      throw err;
    }
  }

  /** Valida e retorna o módulo completo de um objeto de exportações. */
  #extractModule(exported: Record<string, unknown>, name: string): ModuleExport {
    // Prioridade 1: nomes canônicos - valida que o módulo tem handler chamável
    for (const key of CANONICAL_EXPORTS) {
      if (typeof exported[key] === 'function') {
        // Retorna o namespace completo, não apenas a função,
        // para preservar `meta` e demais exportações do módulo.
        return exported as ModuleExport;
      }
    }

    const keys = Object.keys(exported);

    // Prioridade 2: primeira chave que é função diretamente
    if (keys.length >= 1 && typeof exported[keys[0] as string] === 'function') {
      return exported as ModuleExport;
    }

    // Prioridade 3: namespace com função interna
    const first = exported[keys[0] as string];
    if (
      first !== null &&
      typeof first === 'object' &&
      !Array.isArray(first)
    ) {
      const subKeys = Object.keys(first);
      if (
        subKeys.length >= 1 &&
        typeof (first as Record<string, unknown>)[subKeys[0] as string] === 'function'
      ) {
        return first as ModuleExport;
      }
    }

    throw new ModuleResolutionError(name, keys);
  }
}
