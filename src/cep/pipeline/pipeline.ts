// Pipeline composicional de operadores sobre<T>.

import type {
  IPipeline,
  Operator,
  Subscriber,
  Subscription,
} from '../contracts.js';
import { EventStream } from '../streams/event-stream.js';

/** Nó da cadeia de pipeline. */
class PipelineNode<In, Out> {
  readonly #stream: EventStream<Out>;
  readonly #operator: Operator<In, Out>;
  readonly #upstream: EventStream<In> | EventStream<unknown>;
  #upstreamSub: Subscription | null = null;

  constructor(
    upstream: EventStream<In> | EventStream<unknown>,
    operator: Operator<In, Out>,
    name: string,
  ) {
    this.#upstream  = upstream;
    this.#operator  = operator;
    this.#stream    = new EventStream<Out>(name);
  }

  /** Ativa o nó conectando ao upstream. */
  activate(): EventStream<Out> {
    if (this.#upstreamSub !== null) return this.#stream;

    this.#upstreamSub = (this.#upstream as EventStream<In>).subscribe(
      async (event: In) => {
        const result = await this.#operator(event);
        if (result !== null) {
          await this.#stream.emit(result);
        }
      },
    );

    return this.#stream;
  }

  get stream(): EventStream<Out> { return this.#stream; }

  dispose(): void {
    this.#upstreamSub?.cancel();
    this.#upstreamSub = null;
    this.#stream.complete();
  }
}

let _pipelineSeq = 0;

export class Pipeline<T> implements IPipeline<T> {
  /** Stream de origem do pipeline. */
  readonly #source: EventStream<T>;

  /** Lista de nós intermediários. */
  readonly #nodes: PipelineNode<unknown, unknown>[] = [];

  /** Subscriptions dos subscribers finais. */
  readonly #subscriptions: Subscription[] = [];

  constructor(source: EventStream<T>) {
    this.#source = source;
  }

  // IPipeline

  pipe<U>(operator: Operator<T, U>): IPipeline<U> {
    const id     = ++_pipelineSeq;
    const name   = `${this.#source.name}:pipe:${id}`;
    const node   = new PipelineNode<T, U>(this.#currentStream(), operator, name);
    this.#nodes.push(node as unknown as PipelineNode<unknown, unknown>);
    // Cast necessário: o novo Pipeline<U> compartilha os mesmos nós
    return new Pipeline<U>(node.stream);
  }

  filter(predicate: (event: T) => boolean | Promise<boolean>): IPipeline<T> {
     
    return this.pipe(async (event) => {
      const keep = await predicate(event);
      return keep ? event : null;
    });
  }

  map<U>(transform: (event: T) => U | Promise<U>): IPipeline<U> {
    return this.pipe(async (event) => transform(event));
  }

  debounce(ms: number): IPipeline<T> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pending: T | null = null;

    const debounceStream = new EventStream<T>(`${this.#source.name}:debounce`);

    this.#currentStream().subscribe((event: T) => {
      pending = event;
      if (timer !== null) { clearTimeout(timer); }
      timer = setTimeout(() => {
        timer = null;
        if (pending !== null) {
          debounceStream.emit(pending).catch(() => { /* ignore */ });
          pending = null;
        }
      }, ms);
    });

    return new Pipeline<T>(debounceStream);
  }

  throttle(ms: number): IPipeline<T> {
    let lastEmit = 0;
    const throttleStream = new EventStream<T>(`${this.#source.name}:throttle`);

    this.#currentStream().subscribe((event: T) => {
      const now = Date.now();
      if (now - lastEmit >= ms) {
        lastEmit = now;
        throttleStream.emit(event).catch(() => { /* ignore */ });
      }
    });

    return new Pipeline<T>(throttleStream);
  }

  buffer(size: number, flushMs?: number): IPipeline<T[]> {
    const buf: T[] = [];
    const bufStream = new EventStream<T[]>(`${this.#source.name}:buffer`);

    const flush = (): void => {
      if (buf.length === 0) return;
      const batch = buf.splice(0);
      bufStream.emit(batch).catch(() => { /* ignore */ });
    };

    let flushTimer: ReturnType<typeof setInterval> | null = null;
    if (flushMs !== undefined && flushMs > 0) {
      flushTimer = setInterval(flush, flushMs).unref();
    }

    this.#currentStream().subscribe((event: T) => {
      buf.push(event);
      if (buf.length >= size) flush();
    });

    // Limpar timer ao completar stream
    bufStream.complete = new Proxy(bufStream.complete.bind(bufStream), {
      apply(target, thisArg, args) {
        if (flushTimer !== null) { clearInterval(flushTimer); }
        target.apply(thisArg, args as []);
      },
    });

    return new Pipeline<T[]>(bufStream);
  }

  subscribe(subscriber: Subscriber<T>): Subscription {
    // Ativa todos os nós em ordem
    for (const node of this.#nodes) { node.activate(); }

    const sub = this.#currentStream().subscribe(subscriber);
    this.#subscriptions.push(sub);

    return {
      cancel: () => {
        sub.cancel();
        // Quando não há mais subscribers, dispõe os nós intermediários
        // para liberar recursos (timers, memória)
        if (this.#subscriptions.every((s) => s === sub)) {
          this.#disposeNodes();
        }
      },
    };
  }

  // Privado

  /** Retorna o stream mais à frente na cadeia. */
  #currentStream(): EventStream<T> {
    const last = this.#nodes.at(-1);
    if (last === undefined) return this.#source;
    return last.stream as unknown as EventStream<T>;
  }

  #disposeNodes(): void {
    for (const node of [...this.#nodes].reverse()) {
      node.dispose();
    }
    this.#nodes.length = 0;
  }
}
