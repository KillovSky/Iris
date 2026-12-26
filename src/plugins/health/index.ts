// Plugin de exemplo: relatório de saúde do sistema.

import { BasePlugin } from '../base-plugin.js';
import type { PluginContext } from '../../contracts/plugin.js';
import type { EventSubscription } from '../../contracts/event-bus.js';
import type { BaseEvent } from '../../contracts/event-bus.js';

/** Solicita um relatório de saúde do sistema. */
export interface HealthCheckRequestEvent extends BaseEvent {
  readonly type: 'health:check-request';
}

/** Resposta com métricas de saúde do sistema. */
export interface HealthCheckResponseEvent extends BaseEvent {
  readonly type: 'health:check-response';
  readonly uptime: number;
  readonly memoryMb: number;
  readonly status: 'healthy' | 'degraded' | 'unhealthy';
}

/** Plugin de monitoramento de saúde. */
export class HealthPlugin extends BasePlugin {
  readonly meta = {
    id:          'iris/health',
    version:     '2.0.0',
    description: 'Monitoramento de saúde do sistema',
    dependencies: [] as string[],
  } as const;

  /** Referência da assinatura para remoção limpa no stop(). */
  #subscription: EventSubscription | null = null;

  /** Momento de início para cálculo de uptime. */
  #startedAt = 0;

  protected override async onInit(ctx: PluginContext): Promise<void> {
    // Valida configuração antes de iniciar
    const intervalMs = ctx.config['healthCheckIntervalMs'];
    if (intervalMs !== undefined && typeof intervalMs !== 'number') {
      throw new TypeError(
        `health: "healthCheckIntervalMs" deve ser um número, recebeu ${typeof intervalMs}`,
      );
    }
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    this.#startedAt = Date.now();

    // Registra handler - comunica APENAS via EventBus, nunca diretamente
    this.#subscription = ctx.eventBus.on<HealthCheckRequestEvent>(
      'health:check-request',
      async () => {
        const response = this.#buildResponse();
        await ctx.eventBus.emit(response);
        ctx.logger.debug('health: relatório emitido', {
          uptime: response.uptime,
          memMb:  response.memoryMb,
        });
      },
    );
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    // Remove handler - para de responder a novas requisições
    this.#subscription?.unsubscribe();
    this.#subscription = null;
  }

  protected override async onDispose(): Promise<void> {
    // Garante limpeza mesmo se stop() não foi chamado
    this.#subscription?.unsubscribe();
    this.#subscription = null;
  }

  // Privado

  #buildResponse(): HealthCheckResponseEvent {
    const memUsage = process.memoryUsage();
    const memoryMb = Math.round(memUsage.heapUsed / 1_048_576);
    const uptime   = Date.now() - this.#startedAt;

    const status: HealthCheckResponseEvent['status'] =
      memoryMb > 512 ? 'degraded' : 'healthy';

    return {
      type:      'health:check-response',
      timestamp: Date.now(),
      uptime,
      memoryMb,
      status,
    };
  }
}
