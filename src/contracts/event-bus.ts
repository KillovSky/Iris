// Contrato do barramento de eventos interno.

/** Todo evento do sistema estende este tipo. */
export interface BaseEvent {
  /** Identificador canônico do evento. */
  readonly type: string;
  /** Momento da emissão em milissegundos (Date.now()). */
  readonly timestamp: number;
}

/** Handler síncrono ou assíncrono para um evento tipado. */
export type EventHandler<T extends BaseEvent = BaseEvent> = (
  event: T,
) => void | Promise<void>;

/** Token retornado ao registrar um handler. */
export interface EventSubscription {
  /** Remove este handler do barramento de forma idempotente. */
  unsubscribe(): void;
}

/** Barramento de eventos tipado para comunicação interna desacoplada. */
export interface IEventBus {
  /** Publica um evento para todos os handlers registrados no tipo `event.type`. */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  emit<T extends BaseEvent>(event: T): Promise<void>;

  /** Registra um handler permanente para um tipo de evento. */
  on<T extends BaseEvent>(type: string, handler: EventHandler<T>): EventSubscription;

  /**
   * Registra um handler de uso único - removido automaticamente após a primeira invocação, mesmo que o
   * handler falhe.
   */
  once<T extends BaseEvent>(type: string, handler: EventHandler<T>): EventSubscription;

  /** Remove todos os handlers de um tipo de evento. */
  off(type: string): void;
}

/** Emitido quando o Kernel conclui a inicialização de todos os plugins. */
export interface KernelStartedEvent extends BaseEvent {
  readonly type: 'kernel:started';
  readonly pluginCount: number;
}

/** Emitido quando o Kernel inicia o processo de parada ordenada. */
export interface KernelStoppingEvent extends BaseEvent {
  readonly type: 'kernel:stopping';
  readonly reason: string;
}

/** Emitido quando o Kernel conclui a parada de todos os plugins. */
export interface KernelStoppedEvent extends BaseEvent {
  readonly type: 'kernel:stopped';
}

/** Emitido a cada transição de estado de um plugin. */
export interface PluginStateChangedEvent extends BaseEvent {
  readonly type: 'plugin:state-changed';
  readonly pluginId: string;
  readonly from: string;
  readonly to: string;
}

/** Emitido quando um plugin falha em qualquer fase do ciclo de vida. */
export interface PluginErrorEvent extends BaseEvent {
  readonly type: 'plugin:error';
  readonly pluginId: string;
  readonly phase: string;
  readonly error: string;
}