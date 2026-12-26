// Plugin de hot-reload de módulos em tempo real.

import { parseConfig } from '../../utils/config.js';

import { watch as fsWatch }                          from 'node:fs';
import { resolve as pathResolve, extname, relative } from 'node:path';
import { BasePlugin }        from '../base-plugin.js';
import type { PluginContext } from '../../contracts/plugin.js';
import type { IIndexer }     from '../indexer/index.js';
import type { BaseEvent }    from '../../contracts/event-bus.js';

export interface ModuleReloadedEvent extends BaseEvent {
  readonly type:       'reload:module-reloaded';
  readonly filePath:   string;
  readonly moduleName: string;
}

export interface ModuleAddedEvent extends BaseEvent {
  readonly type:     'reload:module-added';
  readonly filePath: string;
}

/** Contrato do adapter de file watching. */
export interface IWatcherAdapter {
  watch(
    dir:      string,
    onChange: (event: 'change' | 'rename', filePath: string) => void,
  ): { close(): void };
}

class NativeFsWatcherAdapter implements IWatcherAdapter {
  watch(
    dir:      string,
    onChange: (event: 'change' | 'rename', filePath: string) => void,
  ): { close(): void } {
    const watcher = fsWatch(
      dir,
      { recursive: true, persistent: false },
      (event, filename) => {
        if (filename != null) onChange(event, filename);
      },
    );
    return { close: () => { watcher.close(); } };
  }
}

interface ReloadConfig {
  watchDir?:    string;   // Padrão: './src'
  extensions?:  string[]; // Padrão: ['.js', '.cjs', '.mjs']
  debounceMs?:  number;   // Padrão: 300
  enabled?:     boolean;  // Padrão: true
}

/** Plugin de hot-reload. */
export class ReloadPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/reload',
    version:      '2.0.0',
    description:  'Hot-reload de módulos por mudanças no sistema de arquivos',
    dependencies: ['iris/indexer'] as string[],
  } as const;

  #watcher:  { close(): void } | null = null;
  #indexer:  IIndexer | null = null;
  readonly #debounce: Map<string, ReturnType<typeof setTimeout>> = new Map();
  #cfg:      ReloadConfig = {};
  #adapter:  IWatcherAdapter = new NativeFsWatcherAdapter();

  /** Injeta um adapter customizado (ex: chokidar) antes do start(). */
  useAdapter(adapter: IWatcherAdapter): void {
    this.#adapter = adapter;
  }

  // Ciclo de vida

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const { config: reloadCfg } = parseConfig<ReloadConfig>(ctx.config, { watchDir: './src', extensions: ['.js', '.cjs', '.mjs'], debounceMs: 300, enabled: true });
    this.#cfg = reloadCfg;
    this.#indexer = ctx.services.get<IIndexer>('iris/indexer');
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    if (!(this.#cfg.enabled ?? true)) {
      ctx.logger.info('Hot-reload desabilitado via config.');
      return;
    }

    const watchDir   = pathResolve(this.#cfg.watchDir ?? './src');
    const extensions = new Set(this.#cfg.extensions ?? ['.js', '.cjs', '.mjs']);
    const debounceMs = this.#cfg.debounceMs ?? 300;

    this.#watcher = this.#adapter.watch(watchDir, (event, filename) => {
      if (!extensions.has(extname(filename))) return;

      const absPath = pathResolve(watchDir, filename);
      const existing = this.#debounce.get(absPath);
      if (existing !== undefined) clearTimeout(existing);

      // eslint-disable-next-line @typescript-eslint/no-misused-promises
      const timer = setTimeout(async () => {
        this.#debounce.delete(absPath);
        await this.#handleChange(absPath, filename, event, ctx);
      }, debounceMs);

      this.#debounce.set(absPath, timer);
    });

    ctx.logger.info('Hot-reload ativo.', { watchDir, debounceMs });
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    this.#watcher?.close();
    this.#watcher = null;

    for (const timer of this.#debounce.values()) clearTimeout(timer);
    this.#debounce.clear();
  }

  protected override async onDispose(): Promise<void> {
    this.#indexer = null;
  }

  // Privado

  async #handleChange(
    absPath:  string,
    filename: string,
    event:    'change' | 'rename',
    ctx:      PluginContext,
  ): Promise<void> {
    if (this.#indexer == null) return;

    const watchDir   = pathResolve(this.#cfg.watchDir ?? './src');
    const rel        = relative(watchDir, absPath);
    const moduleName = rel.split(/[\\\/]/)[0]?.toLowerCase() ?? rel;

    if (event === 'change') {
      const evicted = await this.#indexer.evict(moduleName);
      if (evicted) {
        ctx.logger.info('Hot-reload: módulo ejetado.', { moduleName });
        await ctx.eventBus.emit<ModuleReloadedEvent>({
          type: 'reload:module-reloaded', timestamp: Date.now(), filePath: absPath, moduleName,
        });
      }
    } else {
      await ctx.eventBus.emit<ModuleAddedEvent>({
        type: 'reload:module-added', timestamp: Date.now(), filePath: absPath,
      });
      ctx.logger.info('Hot-reload: arquivo detectado.', { filename });
    }
  }
}
