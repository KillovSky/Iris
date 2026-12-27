// Plugin de integração do motor CEP na Íris.

import { BasePlugin }              from '../base-plugin.js';
import { CepEngine, SYSTEM_STREAMS } from '../../cep/engine/cep-engine.js';
import type { PluginContext }       from '../../contracts/plugin.js';
import type { ICepEngine }          from '../../cep/contracts.js';
import type { BaseEvent }           from '../../contracts/event-bus.js';
import { background } from '../../utils/background.js';

export interface ICepPlugin {
  readonly engine: ICepEngine;
}

export interface CepMetricsEvent extends BaseEvent {
  readonly type:         'cep:metrics';
  readonly totalEmitted: number;
  readonly totalDropped: number;
  readonly uptimeMs:     number;
  readonly streamCount:  number;
}

export class CepPlugin extends BasePlugin implements ICepPlugin {
  readonly meta = {
    id:           'iris/cep',
    version:      '2.0.0',
    description:  'Motor CEP — streams, janelas temporais, correlação de eventos',
    dependencies: [] as string[],
  } as const;

  readonly #engine = new CepEngine();

  get engine(): ICepEngine { return this.#engine; }

  protected override async onInit(ctx: PluginContext): Promise<void> {
    ctx.services.register<ICepPlugin>('iris/cep', this);

    // Bridge bidirecional: EventBus do Kernel → stream 'iris:events'
    // Plugins CEP podem escutar eventos do Kernel via pipeline declarativo
    const eventsStream = this.#engine.getStream<BaseEvent>(SYSTEM_STREAMS.EVENTS);
    ctx.eventBus.on('kernel:started', (e: BaseEvent) => { background(eventsStream.emit(e)); });
    ctx.eventBus.on('kernel:stopping', (e: BaseEvent) => { background(eventsStream.emit(e)); });
    ctx.eventBus.on('plugin:error', (e: BaseEvent) => { background(eventsStream.emit(e)); });

    this.#engine.startMetricsCollection(30_000);

    ctx.logger.info('CepEngine inicializado.', {
      streams: Object.values(SYSTEM_STREAMS).join(', '),
    });
  }

  protected override async onStop(ctx: PluginContext): Promise<void> {
    const snap = this.#engine.metrics();
    await ctx.eventBus.emit<CepMetricsEvent>({
      type:         'cep:metrics',
      timestamp:    Date.now(),
      totalEmitted: snap.totalEmitted,
      totalDropped: snap.totalDropped,
      uptimeMs:     snap.uptimeMs,
      streamCount:  snap.streams.length,
    });
    ctx.logger.info('CepEngine parando.', {
      totalEmitted: snap.totalEmitted,
      totalDropped: snap.totalDropped,
    });
  }

  protected override async onDispose(): Promise<void> {
    await this.#engine.shutdown();
  }
}
