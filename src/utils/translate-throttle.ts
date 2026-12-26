// Limita todas as chamadas de `fetchTranslate()`.

export interface TranslateThrottleConfig {
  /** Máximo de chamadas ao endpoint por `windowMs`, somando TODOS os consumidores. */
  readonly maxCallsPerWindow: number;
  readonly windowMs:          number;
}

/** Limite conservador, para instâncias em muitos grupos. */
const DEFAULT_CONFIG: TranslateThrottleConfig = {
  maxCallsPerWindow: 20,
  windowMs:          60_000,
};

export class TranslateApiThrottle {
  #cfg: TranslateThrottleConfig;
  #calls: number[] = [];

  constructor(cfg: TranslateThrottleConfig = DEFAULT_CONFIG) {
    this.#cfg = cfg;
  }

  /** Permite ajustar o limite em runtime (ex: a partir de `config.json`). */
  configure(cfg: TranslateThrottleConfig): void {
    this.#cfg = cfg;
  }

  /** Tenta reservar uma chamada ao endpoint de tradução. */
  tryReserve(): boolean {
    const now = Date.now();
    this.#calls = this.#calls.filter((t) => now - t < this.#cfg.windowMs);
    if (this.#calls.length >= this.#cfg.maxCallsPerWindow) return false;
    this.#calls.push(now);
    return true;
  }

  /** Estatísticas atuais - útil pra diagnóstico (`!cheats`/dono). */
  stats(): { callsInWindow: number; maxCallsPerWindow: number; windowMs: number } {
    const now = Date.now();
    this.#calls = this.#calls.filter((t) => now - t < this.#cfg.windowMs);
    return {
      callsInWindow:      this.#calls.length,
      maxCallsPerWindow:  this.#cfg.maxCallsPerWindow,
      windowMs:           this.#cfg.windowMs,
    };
  }

  /** Limpa todo estado - usado em testes. */
  reset(): void {
    this.#calls = [];
  }
}

/** Instância única: o limite é compartilhado entre os consumidores. */
export const translateThrottle = new TranslateApiThrottle();
