// Orquestrador principal da Íris - núcleo sem dependências externas.

import type {
  IPlugin,
  PluginRecord,
  PluginContext,
  PluginState,
  IServiceRegistry,
  IEventBus,
  ILoggerProvider,
  ILogger,
  IConfig,
  II18n,
} from '../contracts/index.js';
import type {
  KernelStartedEvent,
  KernelStoppingEvent,
  KernelStoppedEvent,
  PluginStateChangedEvent,
  PluginErrorEvent,
} from '../contracts/event-bus.js';
import {
  PluginNotFoundError,
  DuplicatePluginError,
  CircularDependencyError,
  PluginLifecycleTimeoutError,
  KernelNotStartedError,
} from './errors.js';

export interface KernelDeps {
  readonly loggerProvider: ILoggerProvider;
  readonly eventBus: IEventBus;
  readonly config: IConfig;
  readonly i18n: II18n;
  /** Configuração global bruta - propagada para `ctx.rawConfig` em todos os plugins. */
  readonly rawConfig: IConfig;
  /** Caminho absoluto da raiz do projeto - propagado para `ctx.rootPath` em todos os plugins. */
  readonly rootPath: string;
}

export interface KernelOptions {
  /** Timeout em ms para cada fase do ciclo de vida de um plugin. */
  readonly lifecycleTimeoutMs?: number;

  /** Se `true`, falhas em plugins não interrompem a inicialização dos demais. */
  readonly toleratePluginErrors?: boolean;
}

/** Núcleo da Íris. */
export class Kernel {
  readonly #plugins = new Map<string, PluginRecord>();
  /** Serviços adicionais registrados em runtime via ctx.services.register(). */
  readonly #extraServices = new Map<string, unknown>();

  readonly #deps: KernelDeps;
  readonly #opts: Required<KernelOptions>;

  #running = false;

  constructor(deps: KernelDeps, opts: KernelOptions = {}) {
    this.#deps = deps;
    this.#opts = {
      lifecycleTimeoutMs:   opts.lifecycleTimeoutMs   ?? 10_000,
      toleratePluginErrors: opts.toleratePluginErrors ?? false,
    };
  }

  // API Pública

  /** Registra um plugin no Kernel. */
  register(plugin: IPlugin): this {
    const { id } = plugin.meta;
    if (this.#plugins.has(id)) throw new DuplicatePluginError(id);

    this.#plugins.set(id, {
      plugin,
      state:        'registered',
      registeredAt: Date.now(),
    });

    this.#log().debug(`Plugin registrado: "${id}"`, {
      version: plugin.meta.version,
      deps:    plugin.meta.dependencies?.join(', ') ?? 'none',
    });

    return this;
  }

  /**
   * Disponibiliza um serviço que não é um plugin (por exemplo, o `IrisConfigService`) para
   * `ctx.services.get(id)` e `ctx.indexer.serviceOrNull(id)`.
   */
  provideService(id: string, instance: unknown): this {
    if (this.#plugins.has(id) || this.#extraServices.has(id)) {
      throw new Error(`Serviço "${id}" já registrado.`);
    }
    this.#extraServices.set(id, instance);
    return this;
  }

  /**
   * Inicia o Kernel: executa `init` e depois `start` em todos os plugins na ordem correta de
   * dependências.
   */
  async start(): Promise<void> {
    if (this.#running) {
      this.#log().warn('Kernel já está em execução - ignorando start().');
      return;
    }

    const log = this.#log();
    log.info('Iniciando Kernel...', { plugins: this.#plugins.size });

    const order = this.#resolveDependencyOrder();

    for (const id of order) await this.#runLifecyclePhase(id, 'init');
    for (const id of order) await this.#runLifecyclePhase(id, 'start');

    this.#running = true;

    await this.#deps.eventBus.emit<KernelStartedEvent>({
      type:        'kernel:started',
      timestamp:   Date.now(),
      pluginCount: this.#plugins.size,
    });

    log.info('Kernel iniciado com sucesso.', { plugins: this.#plugins.size });
  }

  /** Para o Kernel graciosamente. */
  async stop(reason = 'shutdown'): Promise<void> {
    if (!this.#running) return;

    const log = this.#log();
    log.info('Parando Kernel...', { reason });

    await this.#deps.eventBus.emit<KernelStoppingEvent>({
      type:      'kernel:stopping',
      timestamp: Date.now(),
      reason,
    });

    const order = this.#resolveDependencyOrder();
    order.reverse();

    for (const id of order) await this.#runLifecyclePhase(id, 'stop');
    for (const id of order) await this.#runDisposePhase(id);

    this.#running = false;

    await this.#deps.eventBus.emit<KernelStoppedEvent>({
      type:      'kernel:stopped',
      timestamp: Date.now(),
    });

    log.info('Kernel parado.');
  }

  /** Retorna o plugin registrado por ID, tipado para o tipo concreto. */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  get<T extends IPlugin>(id: string): T {
    if (!this.#running) throw new KernelNotStartedError();
    const record = this.#plugins.get(id);
    if (record == null) throw new PluginNotFoundError(id);
    return record.plugin as T;
  }

  /** `true` se o Kernel foi iniciado e ainda não parado. */
  get isRunning(): boolean { return this.#running; }

  /** Verifica se um plugin está registrado e em estado `'running'`. */
  isPluginRunning(id: string): boolean {
    return this.#plugins.get(id)?.state === 'running';
  }

  /** Snapshot somente-leitura de todos os registros de plugins. */
  snapshot(): ReadonlyMap<string, Readonly<PluginRecord>> {
    return this.#plugins;
  }

  // Privado

  /** Resolve a ordem de inicialização usando o Algoritmo de Kahn. */
  #resolveDependencyOrder(): string[] {
    const inDegree = new Map<string, number>();
    const graph    = new Map<string, string[]>();

    for (const [id, { plugin }] of this.#plugins) {
      if (!inDegree.has(id)) inDegree.set(id, 0);
      if (!graph.has(id))    graph.set(id, []);

      for (const dep of plugin.meta.dependencies ?? []) {
        if (dep === id) throw new CircularDependencyError([id]); // auto-dependência
        if (!this.#plugins.has(dep)) throw new PluginNotFoundError(dep);
        if (!graph.has(dep)) graph.set(dep, []);
        graph.get(dep)!.push(id);
        inDegree.set(id, (inDegree.get(id) ?? 0) + 1);
      }
    }

    const queue = [...inDegree.entries()]
      .filter(([, d]) => d === 0)
      .map(([id]) => id);

    const order: string[] = [];

    while (queue.length > 0) {
      const id = queue.shift()!;
      order.push(id);
      for (const dependent of graph.get(id) ?? []) {
        const newDegree = (inDegree.get(dependent) ?? 1) - 1;
        inDegree.set(dependent, newDegree);
        if (newDegree === 0) queue.push(dependent);
      }
    }

    if (order.length !== this.#plugins.size) {
      const inCycle = [...inDegree.entries()]
        .filter(([, d]) => d > 0)
        .map(([id]) => id);
      throw new CircularDependencyError(inCycle);
    }

    return order;
  }

  /** Executa uma fase do ciclo de vida (init | start | stop) com timeout. */
  async #runLifecyclePhase(
    id:    string,
    phase: 'init' | 'start' | 'stop',
  ): Promise<void> {
    const record = this.#plugins.get(id)!;
    const ctx    = this.#buildContext(id);

    const STATE_MAP = {
      init:  { running: 'initializing' as PluginState, done: 'initialized' as PluginState },
      start: { running: 'starting'     as PluginState, done: 'running'      as PluginState },
      stop:  { running: 'stopping'     as PluginState, done: 'stopped'      as PluginState },
    } as const;

    const { running, done } = STATE_MAP[phase];
    this.#setState(id, running);

    try {
      await this.#withTimeout(
        record.plugin[phase](ctx),
        this.#opts.lifecycleTimeoutMs,
        id,
        phase,
      );
      this.#setState(id, done);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      record.error = error;
      this.#setState(id, 'error');

      this.#log().error(`Falha na fase "${phase}" do plugin "${id}"`, {
        error: error.message,
      });

      this.#deps.eventBus.emit<PluginErrorEvent>({
        type:      'plugin:error',
        timestamp: Date.now(),
        pluginId:  id,
        phase,
        error:     error.message,
      }).catch(() => { /* ignore */ });

      if (!this.#opts.toleratePluginErrors) throw error;
    }
  }

  /** Executa `dispose()` com timeout. */
  async #runDisposePhase(id: string): Promise<void> {
    const record = this.#plugins.get(id)!;

    try {
      await this.#withTimeout(
        record.plugin.dispose(),
        this.#opts.lifecycleTimeoutMs,
        id,
        'dispose',
      );
      this.#setState(id, 'disposed');
    } catch (err) {
      this.#log().error(`Falha no dispose do plugin "${id}"`, {
        error: String(err),
      });
    }
  }

  /** Constrói o `PluginContext` injetado em cada fase do ciclo de vida. */
  #buildContext(pluginId: string): PluginContext {
    const services: IServiceRegistry = {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
      get: <T = unknown>(id: string): T => {
        const record = this.#plugins.get(id);
        if (record != null) {
          if (record.state === 'error') {
            this.#log().warn(`Plugin "${id}" está em estado de erro mas foi solicitado por "${pluginId}".`);
          }
          return record.plugin as T;
        }
        const extra = this.#extraServices.get(id);
        if (extra !== undefined) return extra as T;
        throw new PluginNotFoundError(id);
      },
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
      getOrNull: <T = unknown>(id: string): T | null => {
        const record = this.#plugins.get(id);
        if (record != null) return record.plugin as T;
        return (this.#extraServices.get(id) as T | undefined) ?? null;
      },
      has: (id: string): boolean => this.#plugins.has(id) || this.#extraServices.has(id),
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
      register: <T = unknown>(id: string, instance: T): void => {
        // Permite que plugins exponham interfaces adicionais (ex: iris/dynamic-commands)
        // sem precisarem ser registrados como IPlugin completo no Kernel.
        this.#extraServices.set(id, instance);
      },
    };

    return {
      logger:   this.#deps.loggerProvider.forScope(pluginId),
      eventBus: this.#deps.eventBus,
      config:   this.#deps.config.scope(pluginId),
      i18n:     this.#deps.i18n,
      services,
      rootPath:   this.#deps.rootPath,
      rawConfig:  this.#deps.rawConfig,
    };
  }

  /** Atualiza o estado de um plugin e emite evento via EventBus. */
  #setState(id: string, state: PluginState): void {
    const record = this.#plugins.get(id)!;
    const from   = record.state;
    record.state = state;

    this.#deps.eventBus.emit<PluginStateChangedEvent>({
      type:      'plugin:state-changed',
      timestamp: Date.now(),
      pluginId:  id,
      from,
      to:        state,
    }).catch(() => { /* ignore */ });
  }

  /** Envolve uma Promise com timeout. */
  #withTimeout<T>(
    promise:  Promise<T>,
    ms:       number,
    pluginId: string,
    phase:    string,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new PluginLifecycleTimeoutError(pluginId, phase, ms));
      }, ms);

      promise.then(
        (v) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(v);
        },
        (e: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(e instanceof Error ? e : new Error(String(e)));
        },
      );
    });
  }

  #log(): ILogger {
    return this.#deps.loggerProvider.forScope('Kernel');
  }
}
