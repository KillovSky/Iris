import type { IEventBus } from '../../../contracts/event-bus.js';
import type { ILogger } from '../../../contracts/logger.js';
import type { TerminalAuditEvent } from '../contracts.js';

export class AuditService {
  readonly #bus: IEventBus;
  readonly #log: ILogger;

  constructor(bus: IEventBus, log: ILogger) {
    this.#bus = bus;
    this.#log = log;
  }

  async record(action: string, ok: boolean, meta: { ip?: string; subject?: string; detail?: string } = {}): Promise<void> {
    const eventBase = {
      type: 'terminal:audit' as const,
      timestamp: Date.now(),
      action,
      ok,
    };
    const event: TerminalAuditEvent = {
      ...eventBase,
      ...(meta.ip != null ? { ip: meta.ip } : {}),
      ...(meta.subject != null ? { subject: meta.subject } : {}),
      ...(meta.detail != null ? { detail: meta.detail } : {}),
    };
    await this.#bus.emit<TerminalAuditEvent>(event);
    const level = ok ? 'info' : 'warn';
    this.#log[level]('terminal audit', { action, ...meta, ok });
  }
}
