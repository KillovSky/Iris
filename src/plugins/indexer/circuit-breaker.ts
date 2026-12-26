// Circuit Breaker com máquina de estados formal.

/** Estado possível de um circuito individual. */
export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

/** Registro interno de estado de um circuito. */
interface CircuitRecord {
  state: CircuitState;
  failures: number;
  successes: number;
  openedAt: number;
  halfOpenAttempts: number;
}

/** Evento emitido quando um circuito muda de estado. */
export interface CircuitStateChangeEvent {
  readonly key: string;
  readonly from: CircuitState;
  readonly to: CircuitState;
  readonly failures: number;
  readonly timestamp: number;
}

/** Callback chamado a cada transição de estado. */
export type CircuitChangeListener = (event: CircuitStateChangeEvent) => void;

/** Lançado quando uma operação é bloqueada com circuito OPEN. */
export class CircuitOpenError extends Error {
  readonly code = 'ERR_CIRCUIT_OPEN';
  readonly remainingMs: number;

  constructor(key: string, remainingMs: number) {
    super(`Circuito aberto para "${key}" - aguarde ${Math.ceil(remainingMs / 1000)}s`);
    this.name = 'CircuitOpenError';
    this.remainingMs = remainingMs;
  }
}

export interface CircuitBreakerOptions {
  /** Falhas consecutivas para abrir o circuito. */
  failureThreshold?: number;
  /** Sucessos consecutivos em HALF_OPEN para fechar. */
  successThreshold?: number;
  /** Tempo em ms que o circuito permanece OPEN. */
  halfOpenTimeoutMs?: number;
  /** Tentativas máximas em HALF_OPEN antes de reabrir. */
  maxHalfOpenAttempts?: number;
  /** Máximo de circuitos monitorados (LRU). */
  maxCircuits?: number;
}

/** Circuit Breaker com LRU implícito via `Map` (insertion-order). */
export class CircuitBreaker {
  readonly #circuits = new Map<string, CircuitRecord>();
  readonly #opts: Required<CircuitBreakerOptions>;
  readonly #listeners: CircuitChangeListener[] = [];

  constructor(opts: CircuitBreakerOptions = {}) {
    this.#opts = {
      failureThreshold:    opts.failureThreshold    ?? 3,
      successThreshold:    opts.successThreshold    ?? 2,
      halfOpenTimeoutMs:   opts.halfOpenTimeoutMs   ?? 30_000,
      maxHalfOpenAttempts: opts.maxHalfOpenAttempts ?? 3,
      maxCircuits:         opts.maxCircuits         ?? 500,
    };
  }

  /** Verifica se uma operação pode prosseguir. */
  guard(key: string): void {
    const circuit = this.#getOrCreate(key);

    if (circuit.state === 'CLOSED') return;

    if (circuit.state === 'OPEN') {
      const elapsed = Date.now() - circuit.openedAt;
      if (elapsed >= this.#opts.halfOpenTimeoutMs) {
        this.#transition(key, circuit, 'HALF_OPEN');
        circuit.successes = 0;
        circuit.halfOpenAttempts = 0;
        return;
      }
      throw new CircuitOpenError(key, this.#opts.halfOpenTimeoutMs - elapsed);
    }

    // HALF_OPEN - contabiliza tentativas
    circuit.halfOpenAttempts += 1;
    if (circuit.halfOpenAttempts > this.#opts.maxHalfOpenAttempts) {
      this.#transition(key, circuit, 'OPEN');
      circuit.openedAt = Date.now();
      throw new CircuitOpenError(key, this.#opts.halfOpenTimeoutMs);
    }
  }

  /** Registra sucesso - pode fechar circuito HALF_OPEN. */
  recordSuccess(key: string): void {
    const circuit = this.#getOrCreate(key);
    if (circuit.state === 'HALF_OPEN') {
      circuit.successes += 1;
      if (circuit.successes >= this.#opts.successThreshold) {
        this.#transition(key, circuit, 'CLOSED');
        circuit.failures = 0;
        circuit.successes = 0;
        circuit.halfOpenAttempts = 0;
      }
    } else if (circuit.state === 'CLOSED') {
      circuit.failures = 0; // reset em sucesso normal
    }
  }

  /** Registra falha - pode abrir o circuito. */
  recordFailure(key: string): void {
    const circuit = this.#getOrCreate(key);
    circuit.failures += 1;

    const shouldOpen =
      circuit.failures >= this.#opts.failureThreshold ||
      circuit.state === 'HALF_OPEN';

    if (shouldOpen) {
      this.#transition(key, circuit, 'OPEN');
      circuit.openedAt = Date.now();
    }
  }

  /** Remove um circuito (reset para CLOSED). */
  reset(key: string): void {
    this.#circuits.delete(key);
  }

  /** Remove todos os circuitos. */
  resetAll(): void {
    this.#circuits.clear();
  }

  /** Snapshot de todos os circuitos ativos. */
  snapshot(): Readonly<Record<string, Readonly<CircuitRecord>>> {
    return Object.fromEntries(
      [...this.#circuits.entries()].map(([k, v]) => [k, { ...v }]),
    );
  }

  /** Registra um listener para mudanças de estado. */
  onStateChange(listener: CircuitChangeListener): void {
    this.#listeners.push(listener);
  }

  // Privado

  #transition(key: string, circuit: CircuitRecord, next: CircuitState): void {
    const from = circuit.state;
    circuit.state = next;

    const event: CircuitStateChangeEvent = {
      key,
      from,
      to: next,
      failures: circuit.failures,
      timestamp: Date.now(),
    };

    for (const listener of this.#listeners) {
      try { listener(event); } catch { /* isolado */ }
    }
  }

  #getOrCreate(key: string): CircuitRecord {
    const existing = this.#circuits.get(key);
    if (existing !== undefined) {
      // Touch LRU - move para o fim
      this.#circuits.delete(key);
      this.#circuits.set(key, existing);
      return existing;
    }

    // LRU eviction ao atingir o limite
    if (this.#circuits.size >= this.#opts.maxCircuits) {
      const lru = this.#circuits.keys().next().value;
      if (lru !== undefined) this.#circuits.delete(lru);
    }

    const record: CircuitRecord = {
      state: 'CLOSED',
      failures: 0,
      successes: 0,
      openedAt: 0,
      halfOpenAttempts: 0,
    };
    this.#circuits.set(key, record);
    return record;
  }
}
