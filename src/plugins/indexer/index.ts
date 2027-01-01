/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters -- API de localização de serviços: o chamador informa o tipo. */
// Plugin Indexer Universal - gateway central de módulos e serviços da Íris.

import { resolve as pathResolve }                      from 'node:path';
import { detectRuntimeMode, commandsPrefix }             from '../../utils/runtime-mode.js';
import { BasePlugin }                       from '../base-plugin.js';
import { PathGuard }                        from './path-guard.js';
import { CircuitBreaker }                   from './circuit-breaker.js';
import { ModuleLoader, sanitizeModuleName } from './module-loader.js';
import { ModuleRegistry }                   from './module-registry.js';
import { MemoryCacheProvider }              from '../../infrastructure/cache/memory.adapter.js';
import { parseConfig }                      from '../../utils/config.js';
import { COMMAND_REGISTRY }                 from '../../modules/commands/registry.js';
import type { PluginContext, IServiceRegistry } from '../../contracts/plugin.js';
import type { ILogger }                     from '../../contracts/logger.js';
import type { IEventBus }                   from '../../contracts/event-bus.js';
import type { ICache }                      from '../../contracts/cache.js';
import type { ModuleExport }                from './module-loader.js';
import type { BaseEvent }                   from '../../contracts/event-bus.js';

export type { ColorsModule, ColorResult }    from '../../utils/modules/colors.js';
export type { ArraysModule, ArrayResult }    from '../../utils/modules/arrays.js';
export type { NumbersModule, NumberResult }  from '../../utils/modules/numbers.js';
export type { StringsModule, StringResult }  from '../../utils/modules/strings.js';
export type { RegexModule, RegexResult }     from '../../utils/modules/regex.js';
export type { OthersModule, OtherResult }    from '../../utils/modules/others.js';
export type { ProfileModule }                from '../../utils/modules/profile.js';
export type { LevelingUtilsModule }          from '../../utils/modules/leveling.js';

export interface IUniversalIndexer {
  /** Retorna módulo do cache síncrono ou `null` se não carregado. */
  tryLoad<T = unknown>(name: string): T | null;
  load(name: string): Promise<ModuleExport>;
  evict(name: string): Promise<boolean>;
  evictAll(): Promise<void>;
  drain(): Promise<void>;
   
  cacheStats(): { size: number; hits: number; misses: number; hitRate: number };
  service<T = unknown>(id: string): T;
  serviceOrNull<T = unknown>(id: string): T | null;
  util<T = unknown>(name: string): T;
  hasUtil(name: string): boolean;
}
export type IIndexer = IUniversalIndexer;

export interface ModuleLoadedEvent extends BaseEvent {
  readonly type: 'indexer:module-loaded'; readonly name: string;
  readonly durationMs: number; readonly fromCache: boolean;
}
export interface ModuleEvictedEvent extends BaseEvent {
  readonly type: 'indexer:module-evicted'; readonly name: string;
}
export interface ModuleLoadErrorEvent extends BaseEvent {
  readonly type: 'indexer:module-error'; readonly name: string; readonly error: string;
}

interface IndexerConfig extends Record<string, unknown> {
  functionsDir?: string; registryPath?: string; baseDir?: string;
  cacheMax?: number; cacheTtlMs?: number;
}

const UTIL_MAP: Array<[string, string]> = [
  ['colors',   '../../utils/modules/colors.js'],
  ['arrays',   '../../utils/modules/arrays.js'],
  ['numbers',  '../../utils/modules/numbers.js'],
  ['strings',  '../../utils/modules/strings.js'],
  ['regex',    '../../utils/modules/regex.js'],
  ['others',   '../../utils/modules/others.js'],
  ['profile',  '../../utils/modules/profile.js'],
  ['leveling', '../../utils/modules/leveling.js'],
];

export class IndexerPlugin extends BasePlugin implements IUniversalIndexer {
  readonly meta = {
    id: 'iris/indexer', version: '2.2.0',
    description: 'Gateway universal: comandos + serviços + utilitários da Íris',
    dependencies: [] as string[],
  } as const;

  #loader:   ModuleLoader   | null = null;
  #registry: ModuleRegistry | null = null;
  #cache:    ICache<ModuleExport> | null = null;
  #logger:   ILogger          | null = null;
  #eventBus: IEventBus        | null = null;
  #services: IServiceRegistry | null = null;
  readonly #utils = new Map<string, Record<string, (...args: unknown[]) => unknown>>();
  /** Cache síncrono de módulos já carregados via `load()`. */
  readonly #loadedSync = new Map<string, unknown>();

  protected override async onInit(ctx: PluginContext): Promise<void> {
    this.#logger = ctx.logger; this.#eventBus = ctx.eventBus; this.#services = ctx.services;

    const { config: cfg } = parseConfig<IndexerConfig>(ctx.config, {
      functionsDir: './src/modules/commands', registryPath: './databases/symlinks.json',
      baseDir: ctx.rootPath, cacheMax: 256, cacheTtlMs: 0,
    });

    const baseDir      = pathResolve(cfg.baseDir ?? ctx.rootPath);
    const registryPath = pathResolve(baseDir, cfg.registryPath ?? './databases/symlinks.json');
    const cacheMax     = cfg.cacheMax ?? 256;
    const cacheTtlMs   = cfg.cacheTtlMs ?? 0;

    // Resolve functionsDir com base no ambiente detectado via process.argv[1].
    // detectRuntimeMode() é confiável mesmo quando dist/ existe (build stale).
    const runtimeMode   = detectRuntimeMode();
    const cmdPrefix     = commandsPrefix(); // 'src/modules/commands' | 'dist/modules/commands'
    const rawDir        = cfg.functionsDir ?? `./src/modules/commands`;
    // Se a config aponta para src/ mas estamos compilados, corrige para dist/
    const correctedDir  = runtimeMode === 'compiled' && rawDir.includes('/src/')
      ? rawDir.replace('/src/', '/dist/')
      : runtimeMode === 'tsx' && rawDir.includes('/dist/')
        ? rawDir.replace('/dist/', '/src/')
        : rawDir;
    const functionsDir  = pathResolve(baseDir, correctedDir.replace('./src/modules/commands', `./${cmdPrefix}`));
    ctx.logger.debug('Indexer runtime-mode detectado.', { runtimeMode, functionsDir });

    const cacheOpts = cacheTtlMs > 0
      ? { maxSize: cacheMax, defaultTtlMs: cacheTtlMs }
      : { maxSize: cacheMax };
    const cache = new MemoryCacheProvider().create<ModuleExport>(cacheOpts);
    this.#cache = cache;

    const breaker = new CircuitBreaker();
    breaker.onStateChange((e) => { ctx.logger.warn('CircuitBreaker', { key: e.key, from: e.from, to: e.to }); });

    this.#loader = new ModuleLoader({
      cache, logger: ctx.logger,
      pathGuard: new PathGuard(baseDir), circuitBreaker: breaker,
    });
    this.#registry = new ModuleRegistry({ registryPath, functionsDir, rootDir: baseDir });
    await this.#registry.load();

    // Seed: garante que todos os comandos do COMMAND_REGISTRY estão registrados.
    // O symlinks.json pode estar desatualizado - esta etapa é a fonte de verdade.
    // Normaliza os paths do registry TypeScript para o formato dist/*.js esperado em runtime.
    await this.#registry.seed(COMMAND_REGISTRY);

    // Auto-descoberta: registra qualquer pasta em disco ainda não no índice.
    // Elimina necessidade de atualizar manualmente registry.ts ao criar novos comandos.
    await this.#registry.seedFromDisk();

    for (const [name, path] of UTIL_MAP) {
      try {
        const mod = await import(path) as Record<string, unknown>;
        const r: Record<string, (...args: unknown[]) => unknown> =
          ('default' in mod && typeof mod['default'] === 'object' && mod['default'] !== null)
            ? mod['default'] as Record<string, (...args: unknown[]) => unknown> : mod as Record<string, (...args: unknown[]) => unknown>;
        this.#utils.set(name, r);
      } catch (err) { ctx.logger.warn(`util '${name}' não carregado.`, { error: String(err) }); }
    }

    ctx.logger.info('Indexer Universal OK.', {
      functionsDir, cacheMax, cacheTtlMs: cacheTtlMs > 0 ? cacheTtlMs : 'no-ttl',
      utils: [...this.#utils.keys()].join(', '),
    });

    // Registra iris/commands para que o dispatcher possa chamar list() e obter
    // a lista de todos os aliases conhecidos (usado em suggestCommand).
    ctx.services.register<{ list(): string[] }>('iris/commands', {
      list: () => Object.values(this.#registry!.entries()).flatMap((e) => [...e.alias]),
    });
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    await this.drain(); this.#logger?.info('Indexer parado.');
  }

  protected override async onDispose(): Promise<void> {
    await this.#loader?.evictAll(); this.#utils.clear();
    this.#loader = this.#registry = this.#cache = this.#logger = this.#eventBus = this.#services = null;
  }

  async load(name: string): Promise<ModuleExport> {
    this.#assertReady();
    const { sanitized, original } = sanitizeModuleName(name);
    if (sanitized !== original.toLowerCase()) this.#logger?.debug('Módulo sanitizado.', { original, sanitized });
    const entry = await this.#registry!.resolve(sanitized);
    if (entry == null) { await this.#emitError(sanitized, 'not found'); throw new Error(`Módulo não encontrado: "${sanitized}"`); }
    const inCache = this.#cache!.has(sanitized), t0 = performance.now();
    try {
      const mod = await this.#loader!.loadAsync(sanitized, entry.place);
      this.#loadedSync.set(sanitized, mod);
      await this.#eventBus?.emit<ModuleLoadedEvent>({
        type: 'indexer:module-loaded', timestamp: Date.now(),
        name: sanitized, durationMs: performance.now() - t0, fromCache: inCache,
      });
      return mod;
    } catch (err) { await this.#emitError(sanitized, String(err)); throw err; }
  }

  async evict(name: string): Promise<boolean> {
    this.#assertReady();
    const { sanitized } = sanitizeModuleName(name);
    const result = await this.#loader!.evict(sanitized);
    if (result) await this.#eventBus?.emit<ModuleEvictedEvent>({ type: 'indexer:module-evicted', timestamp: Date.now(), name: sanitized });
    return result;
  }

  async evictAll(): Promise<void> { this.#assertReady(); await this.#loader!.evictAll(); }
  async drain(): Promise<void>    { await this.#loader?.drain(); }
  cacheStats(): { size: number; hits: number; misses: number; hitRate: number } { return this.#cache?.stats() ?? { size: 0, hits: 0, misses: 0, hitRate: 0 }; }

  /**
   * Retorna o módulo já em cache, ou `null`. Não carrega nem lança erro.
   * @typescript-eslint/no-unnecessary-type-parameters const cards = indexer.tryLoad<{ render(): Buffer }>('cards'); if (cards) { await session.sendMedia(chatId, cards.render()); }
   */
   
  tryLoad<T = unknown>(name: string): T | null {
    const { sanitized } = sanitizeModuleName(name);
    return (this.#loadedSync.get(sanitized) ?? null) as T | null;
  }

  service<T = unknown>(id: string): T {
    if (this.#services == null) throw new Error('IndexerPlugin: não inicializado.');
    return this.#services.get<T>(id);
  }
  serviceOrNull<T = unknown>(id: string): T | null { return this.#services?.getOrNull<T>(id) ?? null; }

  util<T = unknown>(name: string): T {
    const mod = this.#utils.get(name);
    if (mod == null) throw new Error(`Utilitário "${name}" não encontrado. Disponíveis: [${[...this.#utils.keys()].join(', ')}]`);
    return mod as T;
  }
  hasUtil(name: string): boolean { return this.#utils.has(name); }

  #assertReady(): void {
    if (this.#loader == null || this.#registry == null) throw new Error('IndexerPlugin não inicializado.');
  }
  async #emitError(name: string, error: string): Promise<void> {
    await this.#eventBus?.emit<ModuleLoadErrorEvent>({ type: 'indexer:module-error', timestamp: Date.now(), name, error });
  }
}
