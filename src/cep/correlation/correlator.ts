// Correlador temporal entre dois fluxos de eventos heterogêneos.

import type {
  ICorrelator,
  CorrelationPattern,
  CorrelationMatch,
  Subscriber,
  Subscription,
} from '../contracts.js';
import { EventStream } from '../streams/event-stream.js';

interface PendingA<A> {
  readonly event: A;
  readonly key: string;
  readonly ts: number;
}

export class Correlator<A, B> implements ICorrelator<A, B> {
  readonly #pattern: CorrelationPattern<A, B>;

  /** Índice de eventos A por chave de correlação. */
  readonly #pendingA = new Map<string, PendingA<A>[]>();

  readonly #matchStream: EventStream<CorrelationMatch<A, B>>;

  /** Timer de poda de eventos expirados. */
  readonly #pruneTimer: ReturnType<typeof setInterval>;

  constructor(
    pattern: CorrelationPattern<A, B>,
    name: string,
  ) {
    this.#pattern     = pattern;
    this.#matchStream = new EventStream<CorrelationMatch<A, B>>(name);

    // Purga automática a cada `withinMs` para evitar acúmulo de memória
    this.#pruneTimer = setInterval(
      () => this.prune(),
      Math.max(pattern.withinMs, 1_000),
    ).unref();
  }

  // ICorrelator

  feedA(event: A): void {
    const key  = this.#pattern.keyA(event);
    const list = this.#pendingA.get(key) ?? [];
    list.push({ event, key, ts: Date.now() });
    this.#pendingA.set(key, list);
  }

  async feedB(event: B): Promise<CorrelationMatch<A, B> | null> {
    const keyB     = this.#pattern.keyB(event);
    const now      = Date.now();
    const cutoff   = now - this.#pattern.withinMs;
    const pending  = this.#pendingA.get(keyB);

    if (pending == null || pending.length === 0) return null;

    // Busca o evento A mais recente que:
    //   1. Está dentro da janela temporal
    //   2. Satisfaz o predicado `match` (se fornecido)
    let bestIdx = -1;
    let bestTs  = -1;

    for (let i = pending.length - 1; i >= 0; i--) {
      const candidate = pending[i]!;
      if (candidate.ts < cutoff) break; // lista é ordenada por ts, pode parar

      const matchFn = this.#pattern.match;
      if (matchFn !== undefined && !matchFn(candidate.event, event)) continue;

      if (candidate.ts > bestTs) {
        bestTs  = candidate.ts;
        bestIdx = i;
      }
    }

    if (bestIdx < 0) return null;

    const matched = pending.splice(bestIdx, 1)[0]!;
    if (pending.length === 0) this.#pendingA.delete(keyB);

    const result: CorrelationMatch<A, B> = {
      a:              matched.event,
      b:              event,
      latencyMs:      now - matched.ts,
      correlationKey: keyB,
    };

    await this.#matchStream.emit(result);
    return result;
  }

  onMatch(subscriber: Subscriber<CorrelationMatch<A, B>>): Subscription {
    return this.#matchStream.subscribe(subscriber);
  }

  prune(): number {
    const cutoff = Date.now() - this.#pattern.withinMs;
    let pruned   = 0;

    for (const [key, list] of this.#pendingA) {
      const before = list.length;
      // Remove eventos expirados - a lista está em ordem cronológica
      let i = 0;
      while (i < list.length && list[i]!.ts < cutoff) i++;
      if (i > 0) { list.splice(0, i); pruned += i; }
      if (list.length === 0) this.#pendingA.delete(key);
      void before; // suprime lint
    }

    return pruned;
  }

  dispose(): void {
    clearInterval(this.#pruneTimer);
    this.#pendingA.clear();
    this.#matchStream.complete();
  }
}
