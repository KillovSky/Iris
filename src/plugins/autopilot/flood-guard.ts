// Limita todo envio automático do Autopilot.

export interface FloodGuardConfig {
  readonly perChatLimit:         number;
  readonly perChatWindowMs:      number;
  readonly globalLimit:          number;
  readonly globalWindowMs:       number;
  readonly jitterMaxMs:          number;
  readonly cooldownAfterLimitMs: number;
}

export interface FloodGuardDecision {
  readonly allowed: boolean;
  /** Ms de jitter a esperar antes do envio real, se `allowed`. */
  readonly delayMs: number;
  /** Motivo da negação, útil pra log em debug (nunca exposto ao usuário). */
  readonly reason?: 'per-chat-limit' | 'global-limit' | 'global-cooldown';
}

export class AutopilotFloodGuard {
  readonly #cfg: FloodGuardConfig;
  readonly #perChat = new Map<string, number[]>();
  #global: number[] = [];
  #globalCooldownUntil = 0;

  constructor(cfg: FloodGuardConfig) {
    this.#cfg = cfg;
  }

  /** Tenta reservar uma vaga de envio automático para `chatId`. */
  tryReserve(chatId: string): FloodGuardDecision {
    const now = Date.now();

    if (now < this.#globalCooldownUntil) {
      return { allowed: false, delayMs: 0, reason: 'global-cooldown' };
    }

    this.#prune(now);

    if (this.#global.length >= this.#cfg.globalLimit) {
      this.#globalCooldownUntil = now + this.#cfg.cooldownAfterLimitMs;
      return { allowed: false, delayMs: 0, reason: 'global-limit' };
    }

    const chatTimestamps = this.#perChat.get(chatId) ?? [];
    if (chatTimestamps.length >= this.#cfg.perChatLimit) {
      return { allowed: false, delayMs: 0, reason: 'per-chat-limit' };
    }

    // Reserva imediata - evita que duas checagens concorrentes passem juntas.
    this.#global.push(now);
    chatTimestamps.push(now);
    this.#perChat.set(chatId, chatTimestamps);

    const delayMs = Math.floor(Math.random() * this.#cfg.jitterMaxMs);
    return { allowed: true, delayMs };
  }

  /** Estatísticas atuais, úteis para `!autopilot status` (dono/admin). */
  stats(): { globalCount: number; chatsTracked: number; cooldownRemainingMs: number } {
    const now = Date.now();
    this.#prune(now);
    return {
      globalCount:         this.#global.length,
      chatsTracked:        this.#perChat.size,
      cooldownRemainingMs: Math.max(0, this.#globalCooldownUntil - now),
    };
  }

  /** Limpa todo estado - usado em testes e em `dispose()` do plugin. */
  reset(): void {
    this.#perChat.clear();
    this.#global = [];
    this.#globalCooldownUntil = 0;
  }

  #prune(now: number): void {
    this.#global = this.#global.filter((t) => now - t < this.#cfg.globalWindowMs);
    for (const [chatId, timestamps] of this.#perChat) {
      const kept = timestamps.filter((t) => now - t < this.#cfg.perChatWindowMs);
      if (kept.length === 0) this.#perChat.delete(chatId);
      else                   this.#perChat.set(chatId, kept);
    }
  }
}
