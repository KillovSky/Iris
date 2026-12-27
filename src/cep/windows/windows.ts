// Implementações de janelas temporais para agregação de eventos.

import type {
  IWindowedStream,
  WindowOptions,
  WindowResult,
  Subscriber,
  Subscription,
} from '../contracts.js';
import { EventStream } from '../streams/event-stream.js';
import { background } from '../../utils/background.js';

abstract class BaseWindow<T> implements IWindowedStream<T> {
  readonly options: Readonly<WindowOptions>;

  protected readonly _resultStream: EventStream<WindowResult<T>>;

  constructor(options: WindowOptions, name: string) {
    this.options       = Object.freeze({ ...options });
    this._resultStream = new EventStream<WindowResult<T>>(name);
  }

  onWindow(subscriber: Subscriber<WindowResult<T>>): Subscription {
    return this._resultStream.subscribe(subscriber);
  }

  abstract feed(event: T): void;
  abstract flush(): Promise<void>;

  dispose(): void {
    this._resultStream.complete();
    this._onDispose();
  }

  protected _onDispose(): void { /* override se necessário */ }

  protected async _emit(events: T[], startMs: number, endMs: number): Promise<void> {
    if (events.length === 0) return;
    await this._resultStream.emit({
      window:   { startMs, endMs },
      events:   Object.freeze([...events]),
      count:    events.length,
      strategy: this.options.strategy,
    });
  }
}

interface TimestampedEvent<T> {
  readonly event: T;
  readonly ts: number;
}

/** Sliding Window - inclui todos os eventos dentro dos últimos `sizeMs`. */
export class SlidingWindow<T> extends BaseWindow<T> {
  readonly #sizeMs: number;
  readonly #buffer: TimestampedEvent<T>[] = [];

  constructor(options: WindowOptions, name: string) {
    super(options, name);
    this.#sizeMs = options.sizeMs ?? 5_000;
  }

  feed(event: T): void {
    const now    = Date.now();
    const cutoff = now - this.#sizeMs;

    // Purga eventos expirados - O(k) onde k = eventos expirados
    let i = 0;
    while (i < this.#buffer.length && this.#buffer[i]!.ts < cutoff) i++;
    if (i > 0) this.#buffer.splice(0, i);

    this.#buffer.push({ event, ts: now });

    // Emite a janela atual de forma não-bloqueante
    const snapshot = this.#buffer.map((e) => e.event);
    const startMs  = this.#buffer[0]?.ts ?? now;
    background(this._emit(snapshot, startMs, now));
  }

  async flush(): Promise<void> {
    const now = Date.now();
    const snapshot = this.#buffer.map((e) => e.event);
    const startMs  = this.#buffer[0]?.ts ?? now;
    await this._emit(snapshot, startMs, now);
    this.#buffer.length = 0;
  }
}

/** Tumbling Window - janela fixa que reinicia ao expirar. */
export class TumblingWindow<T> extends BaseWindow<T> {
  readonly #sizeMs: number;
  readonly #buffer: T[] = [];
  #windowStart: number;
  readonly #timer: ReturnType<typeof setInterval>;

  constructor(options: WindowOptions, name: string) {
    super(options, name);
    this.#sizeMs       = options.sizeMs ?? 10_000;
    this.#windowStart  = Date.now();
    this.#timer        = setInterval(() => { background(this.flush()); }, this.#sizeMs).unref();
  }

  feed(event: T): void {
    this.#buffer.push(event);
  }

  async flush(): Promise<void> {
    if (this.#buffer.length === 0) return;
    const now      = Date.now();
    const snapshot = this.#buffer.splice(0);
    const start    = this.#windowStart;
    this.#windowStart = now;
    await this._emit(snapshot, start, now);
  }

  protected override _onDispose(): void {
    clearInterval(this.#timer);
    this.#buffer.length = 0;
  }
}

/** Session Window - fecha após inatividade de `sizeMs`. */
export class SessionWindow<T> extends BaseWindow<T> {
  readonly #gapMs: number;
  readonly #buffer: T[] = [];
  #windowStart: number = Date.now();
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: WindowOptions, name: string) {
    super(options, name);
    this.#gapMs = options.sizeMs ?? 30_000;
  }

  feed(event: T): void {
    if (this.#buffer.length === 0) {
      this.#windowStart = Date.now();
    }
    this.#buffer.push(event);
    this.#resetTimer();
  }

  async flush(): Promise<void> {
    this.#clearTimer();
    if (this.#buffer.length === 0) return;
    const now      = Date.now();
    const snapshot = this.#buffer.splice(0);
    const start    = this.#windowStart;
    this.#windowStart = now;
    await this._emit(snapshot, start, now);
  }

  protected override _onDispose(): void {
    this.#clearTimer();
    this.#buffer.length = 0;
  }

  #resetTimer(): void {
    this.#clearTimer();
    this.#timer = setTimeout(() => { background(this.flush()); }, this.#gapMs);
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (this.#timer.unref != null) this.#timer.unref();
  }

  #clearTimer(): void {
    if (this.#timer !== null) { clearTimeout(this.#timer); this.#timer = null; }
  }
}

/** Count Window - fecha quando `sizeCount` eventos são acumulados. */
export class CountWindow<T> extends BaseWindow<T> {
  readonly #sizeCount: number;
  readonly #buffer: T[] = [];
  #windowStart: number = Date.now();
  #timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: WindowOptions, name: string) {
    super(options, name);
    this.#sizeCount = options.sizeCount ?? 100;

    // Flush periódico opcional via slideMs como "max wait"
    if (options.slideMs !== undefined && options.slideMs > 0) {
      this.#timer = setInterval(() => { background(this.flush()); }, options.slideMs).unref();
    }
  }

  feed(event: T): void {
    if (this.#buffer.length === 0) this.#windowStart = Date.now();
    this.#buffer.push(event);
    if (this.#buffer.length >= this.#sizeCount) { this.flush().catch(() => { /* ignore */ }); }
  }

  async flush(): Promise<void> {
    if (this.#buffer.length === 0) return;
    const now      = Date.now();
    const snapshot = this.#buffer.splice(0);
    const start    = this.#windowStart;
    this.#windowStart = now;
    await this._emit(snapshot, start, now);
  }

  protected override _onDispose(): void {
    if (this.#timer !== null) { clearInterval(this.#timer); this.#timer = null; }
    this.#buffer.length = 0;
  }
}

/** Cria a implementação de janela correta para a estratégia configurada. */
export function createWindow<T>(
  options: WindowOptions,
  name: string,
): IWindowedStream<T> {
  switch (options.strategy) {
    case 'sliding':  return new SlidingWindow<T>(options, name);
    case 'tumbling': return new TumblingWindow<T>(options, name);
    case 'session':  return new SessionWindow<T>(options, name);
    case 'count':    return new CountWindow<T>(options, name);
    default: {
      const _exhaustive: never = options.strategy;
      throw new Error(`Estratégia de janela desconhecida: ${String(_exhaustive)}`);
    }
  }
}
