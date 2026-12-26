// Contratos formais do motor CEP (Complex Event Processing) da Íris.

/** Função de transformação pura aplicada a cada evento no pipeline. */
export type Operator<In, Out> = (
  event: In,
) => Out | null | Promise<Out | null>;

/** Subscriber final de um pipeline. */
export type Subscriber<T> = (event: T) => void | Promise<void>;

/** Token de cancelamento. */
export interface Subscription {
  cancel(): void;
}

/** Janela de tempo - define bounds temporais para agregação de eventos. */
export interface TimeWindow {
  readonly startMs: number;
  readonly endMs: number;
}

/** Estratégia de janela temporal. */
export type WindowStrategy = 'sliding' | 'tumbling' | 'session' | 'count';

export interface WindowOptions {
  readonly strategy: WindowStrategy;
  /** Tamanho da janela em ms (sliding/tumbling) ou gap de inatividade (session). */
  readonly sizeMs?: number;
  /** Tamanho da janela em número de eventos (count). */
  readonly sizeCount?: number;
  /** Deslizamento em ms para sliding window (padrão: 1 evento = sizeMs/2). */
  readonly slideMs?: number;
}

/** Resultado de uma janela fechada - contém todos os eventos do período. */
export interface WindowResult<T> {
  readonly window: TimeWindow;
  readonly events: readonly T[];
  readonly count: number;
  readonly strategy: WindowStrategy;
}

/** Padrão de correlação entre dois tipos de eventos. */
export interface CorrelationPattern<A, B> {
  /** Janela temporal máxima entre o evento A e o evento B. */
  readonly withinMs: number;
  /** Função de chave de correlação. */
  readonly keyA: (event: A) => string;
  readonly keyB: (event: B) => string;
  /** Predicado de match final: recebe A e B candidatos. */
  readonly match?: (a: A, b: B) => boolean;
}

export interface CorrelationMatch<A, B> {
  readonly a: A;
  readonly b: B;
  readonly latencyMs: number;
  readonly correlationKey: string;
}

/** Stream tipado de eventos - unidade básica do CEP. */
export interface IEventStream<T> {
  readonly name: string;

  /** Emite um evento para todos os subscribers registrados. */
  emit(event: T): Promise<void>;

  /** Registra um subscriber. */
  subscribe(subscriber: Subscriber<T>): Subscription;

  /** Encerra o stream permanentemente. */
  complete(): void;

  /** `true` se o stream ainda está ativo. */
  readonly isActive: boolean;

  /** Número de subscribers ativos. */
  readonly subscriberCount: number;
}

/** Pipeline composicional sobre um IEventStream<T>. */
export interface IPipeline<T> {
  /** Adiciona um operador de transformação. */
  pipe<U>(operator: Operator<T, U>): IPipeline<U>;

  /** Filtro declarativo - descarta eventos onde `predicate` retorna `false`. */
  filter(predicate: (event: T) => boolean | Promise<boolean>): IPipeline<T>;

  /** Mapa declarativo - transforma sem possibilidade de descarte. */
  map<U>(transform: (event: T) => U | Promise<U>): IPipeline<U>;

  /** Debounce: descarta eventos enquanto novos chegam dentro de `ms`. */
  debounce(ms: number): IPipeline<T>;

  /** Throttle: emite no máximo um evento por `ms`. */
  throttle(ms: number): IPipeline<T>;

  /** Buffer: acumula eventos em lotes de tamanho `size` ou a cada `flushMs`. */
  buffer(size: number, flushMs?: number): IPipeline<T[]>;

  /** Registra o subscriber final. */
  subscribe(subscriber: Subscriber<T>): Subscription;
}

/** Stream com janelamento temporal. */
export interface IWindowedStream<T> {
  readonly options: Readonly<WindowOptions>;

  /** Alimenta um evento na janela atual. */
  feed(event: T): void;

  /** Registra subscriber para janelas fechadas. */
  onWindow(subscriber: Subscriber<WindowResult<T>>): Subscription;

  /** Força o fechamento e emissão da janela atual. */
  flush(): Promise<void>;

  /** Libera recursos. */
  dispose(): void;
}

/** Correlacionador de eventos entre dois streams. */
export interface ICorrelator<A, B> {
  /** Registra um evento do tipo A para correlação futura. */
  feedA(event: A): void;

  /** Registra um evento do tipo B. */
  feedB(event: B): Promise<CorrelationMatch<A, B> | null>;

  /** Subscriber de matches. */
  onMatch(subscriber: Subscriber<CorrelationMatch<A, B>>): Subscription;

  /** Limpa eventos A expirados. */
  prune(): number;

  /** Libera recursos e subscriptions. */
  dispose(): void;
}

/** Orquestrador central do sistema CEP. */
export interface ICepEngine {
  /** Cria um novo stream tipado com o nome dado. */
  createStream<T>(name: string): IEventStream<T>;

  /** Retorna um stream existente pelo nome. */
  getStream<T>(name: string): IEventStream<T>;

  /** Cria um pipeline sobre um stream existente. */
  pipeline<T>(streamName: string): IPipeline<T>;

  /** Emite um erro no stream iris:errors com contexto opcional. */
  emitError(error: unknown, context?: Record<string, unknown>): Promise<void>;

  /** Cria uma janela temporal sobre um stream existente. */
  window<T>(streamName: string, options: WindowOptions): IWindowedStream<T>;

  /** Cria um correlador entre dois streams. */
  correlate<A, B>(
    streamA: string,
    streamB: string,
    pattern: CorrelationPattern<A, B>,
  ): ICorrelator<A, B>;

  /** Snapshot de métricas do engine. */
  metrics(): CepMetrics;

  /** Encerra todos os streams e libera recursos. */
  shutdown(): Promise<void>;
}

export interface StreamMetrics {
  readonly name: string;
  readonly emitted: number;
  readonly dropped: number;
  readonly subscriberCount: number;
  readonly avgLatencyMs: number;
}

export interface CepMetrics {
  readonly streams: readonly StreamMetrics[];
  readonly totalEmitted: number;
  readonly totalDropped: number;
  readonly uptimeMs: number;
}
