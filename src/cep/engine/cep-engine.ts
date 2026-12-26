// Motor CEP central da Íris.

import type {
  ICepEngine,
  IEventStream,
  IPipeline,
  IWindowedStream,
  ICorrelator,
  WindowOptions,
  CorrelationPattern,
  CepMetrics,
  StreamMetrics,
} from '../contracts.js';
import { EventStream } from '../streams/event-stream.js';
import { Pipeline } from '../pipeline/pipeline.js';
import { createWindow } from '../windows/windows.js';
import { Correlator } from '../correlation/correlator.js';

export const SYSTEM_STREAMS = Object.freeze({
  MESSAGES:  'iris:messages',
  COMMANDS:  'iris:commands',
  EVENTS:    'iris:events',
  ERRORS:    'iris:errors',
  METRICS:   'iris:metrics',
  SPAM:      'iris:spam',
  LEVELING:  'iris:leveling',
  SESSION:   'iris:session',
} as const);

export type SystemStreamName = typeof SYSTEM_STREAMS[keyof typeof SYSTEM_STREAMS];

export class CepEngine implements ICepEngine {
  readonly #streams    = new Map<string, EventStream<unknown>>();
  readonly #windows:     IWindowedStream<unknown>[]       = [];
  readonly #correlators: ICorrelator<unknown, unknown>[]  = [];

  readonly #startedAt  = Date.now();
  #metricsTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    // Pré-registra streams de sistema para acesso imediato por qualquer plugin
    for (const name of Object.values(SYSTEM_STREAMS)) {
      this.#streams.set(name, new EventStream<unknown>(name));
    }
  }

  // ICepEngine

  createStream<T>(name: string): IEventStream<T> {
    if (this.#streams.has(name)) {
      throw new Error(`CepEngine: stream "${name}" já registrado.`);
    }
    const stream = new EventStream<T>(name);
    this.#streams.set(name, stream as unknown as EventStream<unknown>);
    return stream;
  }

  getStream<T>(name: string): IEventStream<T> {
    const stream = this.#streams.get(name);
    if (stream == null) throw new Error(`CepEngine: stream "${name}" não encontrado.`);
    return stream as unknown as IEventStream<T>;
  }

  pipeline<T>(streamName: string): IPipeline<T> {
    const stream = this.getStream<T>(streamName);
    return new Pipeline<T>(stream as unknown as EventStream<T>);
  }

  window<T>(streamName: string, options: WindowOptions): IWindowedStream<T> {
    const stream    = this.getStream<T>(streamName);
    const winName   = `${streamName}:win:${options.strategy}`;
    const win       = createWindow<T>(options, winName);

    // Alimenta a janela automaticamente a partir do stream
    stream.subscribe((event) => {
      (win).feed(event);
    });

    this.#windows.push(win);
    return win;
  }

  correlate<A, B>(
    streamA: string,
    streamB: string,
    pattern: CorrelationPattern<A, B>,
  ): ICorrelator<A, B> {
    const sA    = this.getStream<A>(streamA);
    const sB    = this.getStream<B>(streamB);
    const name  = `correlator:${streamA}+${streamB}`;
    const corr  = new Correlator<A, B>(pattern, name);

    // Auto-wire: eventos dos streams alimentam o correlador
    sA.subscribe((event) => { corr.feedA(event); });
    void sB.subscribe((event) => { corr.feedB(event).catch(() => { /* ignore */ }); });

    this.#correlators.push(corr);
    return corr;
  }

  metrics(): CepMetrics {
    const streams: StreamMetrics[] = [...this.#streams.values()].map(
      (s) => (s).metricsSnapshot(),
    );

    const totalEmitted = streams.reduce((a, s) => a + s.emitted, 0);
    const totalDropped = streams.reduce((a, s) => a + s.dropped, 0);

    return {
      streams:      Object.freeze(streams),
      totalEmitted,
      totalDropped,
      uptimeMs:     Date.now() - this.#startedAt,
    };
  }

  async shutdown(): Promise<void> {
    if (this.#metricsTimer !== null) {
      clearInterval(this.#metricsTimer);
      this.#metricsTimer = null;
    }

    // Dispõe correladores antes de fechar streams
    for (const c of this.#correlators) c.dispose();
    this.#correlators.length = 0;

    // Dispõe janelas
    for (const w of this.#windows) w.dispose();
    this.#windows.length = 0;

    // Emite evento de shutdown e fecha todos os streams
    const metricsStream = this.#streams.get(SYSTEM_STREAMS.METRICS);
    if (metricsStream?.isActive != null) {
      await metricsStream.emit({ type: 'cep:shutdown', timestamp: Date.now() });
    }

    for (const stream of this.#streams.values()) {
      stream.complete();
    }
    this.#streams.clear();
  }

  // Helpers de conveniência

  /** Ativa coleta periódica de métricas. */
  startMetricsCollection(intervalMs = 30_000): void {
    if (this.#metricsTimer !== null) return;

    const metricsStream = this.getStream<CepMetrics>(SYSTEM_STREAMS.METRICS);
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    this.#metricsTimer  = setInterval(async () => {
      await metricsStream.emit(this.metrics());
    }, intervalMs).unref();
  }

  /** Emite um erro isolado no stream `iris:errors`. */
  async emitError(error: unknown, context?: Record<string, unknown>): Promise<void> {
    const errStream = this.#streams.get(SYSTEM_STREAMS.ERRORS);
    if (errStream?.isActive == null) return;
    try {
      await errStream.emit({ error, context, timestamp: Date.now() });
    } catch { /* isolado */ }
  }
}
