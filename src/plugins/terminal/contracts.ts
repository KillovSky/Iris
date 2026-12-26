import type { BaseEvent } from '../../contracts/event-bus.js';

export type TerminalCapability =
  | 'read_logs'
  | 'exec_shell'
  | 'send_message'
  | 'admin_config';

export interface TerminalSession {
  readonly sessionId: string;
  readonly subject: string;
  readonly capabilities: readonly TerminalCapability[];
  readonly expiresAt: number;
  /** IP vinculado à sessão - validado em cada requisição autenticada. */
  readonly boundIp: string;
  /** HMAC do sessionId+ip+expiresAt. */
  readonly hmac: string;
}

export interface TerminalCommandRequest {
  readonly command: string;
  readonly cwd?: string;
  readonly timeoutMs?: number;
}

export interface TerminalAuditEvent extends BaseEvent {
  readonly type: 'terminal:audit';
  readonly action: string;
  readonly ip?: string;
  readonly subject?: string;
  readonly ok: boolean;
  readonly detail?: string;
}

export interface TerminalLogEvent extends BaseEvent {
  readonly type: 'terminal:log';
  readonly level: 'debug' | 'info' | 'warn' | 'error';
  readonly message: string;
}

export interface TerminalExecEvent extends BaseEvent {
  readonly type: 'terminal:exec';
  readonly command: string;
  readonly ok: boolean;
  readonly durationMs: number;
  readonly subject?: string;
}