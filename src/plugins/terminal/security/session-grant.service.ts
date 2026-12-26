import type { TerminalSession } from '../contracts.js';

export class SessionGrantService {
  readonly #sessions = new Map<string, TerminalSession>();

  set(session: TerminalSession): void {
    this.#sessions.set(session.sessionId, session);
  }

  get(sessionId: string | undefined): TerminalSession | null {
    if (sessionId == null) return null;
    const s = this.#sessions.get(sessionId);
    if (s == null) return null;
    if (s.expiresAt <= Date.now()) {
      this.#sessions.delete(sessionId);
      return null;
    }
    return s;
  }

  revoke(sessionId: string): void {
    this.#sessions.delete(sessionId);
  }

  prune(): number {
    let removed = 0;
    const now = Date.now();
    for (const [k, v] of this.#sessions) {
      if (v.expiresAt <= now) {
        this.#sessions.delete(k);
        removed++;
      }
    }
    return removed;
  }
}
