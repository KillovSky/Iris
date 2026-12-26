// Implementação in-memory do barramento de eventos.

import type {
  BaseEvent,
  EventHandler,
  EventSubscription,
  IEventBus,
} from '../contracts/event-bus.js';
import type { ILogger } from '../contracts/logger.js';

/** Registro interno de um handler com identificador único para remoção. */
interface HandlerRecord {
  readonly id: symbol;
  readonly fn: EventHandler;
  readonly once: boolean;
}

/** Barramento de eventos em memória. */
export class EventBus implements IEventBus {
  /** Mapa de tipo de evento → lista de registros de handlers. */
  readonly #handlers = new Map<string, HandlerRecord[]>();
  readonly #logger: ILogger;

  constructor(logger: ILogger) {
    this.#logger = logger;
  }

  // IEventBus

  /** Emite um evento para todos os handlers registrados. */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  async emit<T extends BaseEvent>(event: T): Promise<void> {
    const list = this.#handlers.get(event.type);
    if (list == null || list.length === 0) return;

    // Snapshot defensivo - protege contra remoção durante iteração
    const snapshot = [...list];

    // Remove handlers `once` antes de executar - garante exatamente-uma-vez
    // mesmo em caso de falha do handler
    const hasOnce = snapshot.some((h) => h.once);
    if (hasOnce) {
      // Conjunto de IDs a remover - apenas os `once` do snapshot atual
      const onceIds = new Set(snapshot.filter((h) => h.once).map((h) => h.id));
      const remaining = list.filter((h) => !onceIds.has(h.id));
      if (remaining.length === 0) {
        this.#handlers.delete(event.type);
      } else {
        this.#handlers.set(event.type, remaining);
      }
    }

    // Executa todos em paralelo; falhas são isoladas por handler
    const results = await Promise.allSettled(
      snapshot.map((h) => Promise.resolve(h.fn(event))),
    );

    for (const result of results) {
      if (result.status === 'rejected') {
        this.#logger.error('Erro isolado em handler de evento', {
          eventType: event.type,
          error: String(result.reason),
        });
      }
    }
  }

  /** Registra um handler permanente. */
  on<T extends BaseEvent>(
    type: string,
    handler: EventHandler<T>,
  ): EventSubscription {
    return this.#register(type, handler as EventHandler, false);
  }

  /** Registra um handler de uso único. */
  once<T extends BaseEvent>(
    type: string,
    handler: EventHandler<T>,
  ): EventSubscription {
    return this.#register(type, handler as EventHandler, true);
  }

  /** Remove todos os handlers de um tipo de evento. */
  off(type: string): void {
    this.#handlers.delete(type);
  }

  // Privado

  #register(type: string, fn: EventHandler, once: boolean): EventSubscription {
    const id = Symbol(`${type}:handler`);
    const record: HandlerRecord = { id, fn, once };

    if (!this.#handlers.has(type)) {
      this.#handlers.set(type, []);
    }
    this.#handlers.get(type)!.push(record);

    return {
      unsubscribe: () => {
        const list = this.#handlers.get(type);
        if (list == null) return;
        const filtered = list.filter((h) => h.id !== id);
        if (filtered.length === 0) {
          this.#handlers.delete(type);
        } else {
          this.#handlers.set(type, filtered);
        }
      },
    };
  }
}
