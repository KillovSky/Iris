// Classe base auxiliar para implementação de plugins.

import type { IPlugin, PluginMeta, PluginContext } from '../contracts/plugin.js';
import type { ILogger }    from '../contracts/logger.js';
import type { IEventBus }  from '../contracts/event-bus.js';

/** Classe base para plugins da Íris. */
export abstract class BasePlugin implements IPlugin {
  abstract readonly meta: PluginMeta;

  // Referências retidas após init() - apenas infraestrutura, nunca o ctx inteiro.
  #logger:   ILogger   | null = null;
  #eventBus: IEventBus | null = null;

  // Getters protegidos

  /** Logger disponível a partir de `init()`. */
  protected get log(): ILogger {
    if (this.#logger == null) {
      throw new Error(`${this.meta.id}: logger acessado antes de init().`);
    }
    return this.#logger;
  }

  /** EventBus disponível a partir de `init()`. */
  protected get bus(): IEventBus {
    if (this.#eventBus == null) {
      throw new Error(`${this.meta.id}: eventBus acessado antes de init().`);
    }
    return this.#eventBus;
  }

  // Ciclo de vida público (IPlugin)

  /** Fase init - armazena infraestrutura e delega para `onInit`. */
  async init(ctx: PluginContext): Promise<void> {
    this.#logger   = ctx.logger;
    this.#eventBus = ctx.eventBus;
    await this.onInit(ctx);
  }

  /** Fase start - delega para `onStart`. */
  async start(ctx: PluginContext): Promise<void> {
    await this.onStart(ctx);
  }

  /** Fase stop - delega para `onStop`. */
  async stop(ctx: PluginContext): Promise<void> {
    await this.onStop(ctx);
  }

  /** Fase dispose - delega para `onDispose` e limpa referências retidas. */
  async dispose(): Promise<void> {
    await this.onDispose();
    this.#logger   = null;
    this.#eventBus = null;
  }

  // Hooks para sobrescrita

  /** Hook de inicialização. */
   
  protected async onInit(_ctx: PluginContext): Promise<void> {}

  /** Hook de ativação. */
   
  protected async onStart(_ctx: PluginContext): Promise<void> {}

  /** Hook de parada. */
   
  protected async onStop(_ctx: PluginContext): Promise<void> {}

  /** Hook de limpeza. */
  protected async onDispose(): Promise<void> {}
}
