// Implementação de IEventStream<T> com isolamento de falhas e métricas.

import type {
  IEventStream,
  Subscriber,
  Subscription,
  StreamMetrics,
} from '../contracts.js';

/** Registro interno de um subscriber com ID único. */
interface SubscriberRecord<T> {
  readonly id: symbol;
  readonly fn: Subscriber<T>;
}

/** Acumulador de latência por média móvel exponencial (EMA). */
class LatencyTracker {
  #ema = 0;
  #count = 0;
  readonly #alpha = 0.1;

  record(latencyMs: number): void {
    if (this.#count === 0) {
      this.#ema = latencyMs;
    } else {
      this.#ema = this.#alpha * latencyMs + (1 - this.#alpha) * this.#ema;
    }
    this.#count++;
  }

  get avg(): number { return this.#ema; }
  get total(): number { return this.#count; }
}

export class EventStream<T> implements IEventStream<T> {
  readonly name: string;

  readonly #subscribers = new Map<symbol, SubscriberRecord<T>>();
  readonly #latency = new LatencyTracker();

  #active = true;
  #emitted = 0;
  #dropped = 0;

  constructor(name: string) {
    this.name = name;
  }

  // IEventStream

  async emit(event: T): Promise<void> {
    if (!this.#active) { this.#dropped++; return; }
    if (this.#subscribers.size === 0) { this.#emitted++; return; }

    const t0 = performance.now();

    // Copia o array para que remoções feitas por um handler não afetem a iteração.
    const records = [...this.#subscribers.values()];

    const results = await Promise.allSettled(
      records.map((r) => Promise.resolve(r.fn(event))),
    );

    this.#latency.record(performance.now() - t0);
    this.#emitted++;

    // Erros em subscribers individuais são silenciados intencionalmente.
    // O chamador (engine) é responsável por logar via métricas ou callbacks.
    for (const result of results) {
      if (result.status === 'rejected') {
        this.#dropped++;
      }
    }
  }

  subscribe(subscriber: Subscriber<T>): Subscription {
    const id = Symbol(`${this.name}:sub`);
    this.#subscribers.set(id, { id, fn: subscriber });

    return {
      cancel: () => {
        this.#subscribers.delete(id);
      },
    };
  }

  complete(): void {
    this.#active = false;
    this.#subscribers.clear();
  }

  get isActive(): boolean { return this.#active; }
  get subscriberCount(): number { return this.#subscribers.size; }

  // Métricas (acesso interno ao engine)

  metricsSnapshot(): StreamMetrics {
    return {
      name:            this.name,
      emitted:         this.#emitted,
      dropped:         this.#dropped,
      subscriberCount: this.#subscribers.size,
      avgLatencyMs:    this.#latency.avg,
    };
  }
}
