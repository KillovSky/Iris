// Gateway WebSocket nativo do terminal.

import type { Server as HttpServer, IncomingMessage } from 'node:http';
import type { Server as HttpsServer }                 from 'node:https';
import { WebSocketServer, WebSocket }                 from 'ws';
import type { SessionGrantService }                   from '../security/session-grant.service.js';
import type { AuthService }                           from '../security/auth.service.js';
import type { AuditService }                          from '../observability/audit.service.js';
import type { CommandExecutionService }               from '../execution/command-execution.service.js';
import type { TerminalCommandRequest }                from '../contracts.js';
import { background } from '../../../utils/background.js';

/** Marca interna para controlar o estado de heartbeat por socket. */
type AliveSocket = WebSocket & { isAlive: boolean };

const HEARTBEAT_INTERVAL_MS = 30_000;
const WS_PATH               = '/messages';

export class WebSocketGateway {
  #wss:           WebSocketServer | null = null;
  #heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  readonly #clients:  Set<AliveSocket> = new Set();
  readonly #sessions: SessionGrantService;
  readonly #auth:     AuthService;
  readonly #audit:    AuditService;
  readonly #exec:     CommandExecutionService;

  constructor(sessions: SessionGrantService, auth: AuthService, audit: AuditService, exec: CommandExecutionService) {
    this.#sessions = sessions;
    this.#auth     = auth;
    this.#audit    = audit;
    this.#exec     = exec;
  }

  #trustProxy: boolean = true;

  /** Configurar antes de attach. */
  setTrustProxy(trust: boolean): void {
    this.#trustProxy = trust;
  }

  attach(server: HttpServer | HttpsServer): void {
    // Criar o WebSocketServer apenas uma vez - para servidores adicionais (HTTPS)
    // apenas registra o listener de upgrade no novo server.
    if (this.#wss == null) {
      this.#wss = new WebSocketServer({ noServer: true });
      this.#setupWss();
    }

    server.on('upgrade', (req: IncomingMessage, socket, head) => {
      if (req.url !== WS_PATH) return;

      const sessionId  = this.#extractSession(req);
      const session    = this.#sessions.get(sessionId);
      const ip         = this.#resolveIp(req);
      const verifyIp   = session?.boundIp === 'unbound' ? 'unbound' : ip;
      const authorized = session != null
        && session.capabilities.includes('read_logs')
        && this.#auth.verifySession(session, verifyIp);

      background(this.#audit.record('ws.auth', authorized, session?.subject != null ? { subject: session.subject, ip } : { ip }));

      if (!authorized) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      this.#wss!.handleUpgrade(req, socket, head, (ws: WebSocket) => {
        void this.#wss!.emit('connection', ws, req);
      });
    });
  }

  #resolveIp(req: IncomingMessage): string {
    if (this.#trustProxy) {
      const xff = req.headers['x-forwarded-for'];
      if (typeof xff === 'string' && xff.length > 0) return xff.split(',')[0]!.trim();
    }
    return req.socket.remoteAddress ?? 'unknown';
  }

  #setupWss(): void {
    this.#wss!.on('connection', (rawWs: WebSocket, req: IncomingMessage) => {
      const ws      = rawWs as AliveSocket;
      ws.isAlive    = true;
      const session = this.#sessions.get(this.#extractSession(req))!;

      this.#clients.add(ws);
      ws.send(JSON.stringify({ ok: true, type: 'connected' }));

      ws.on('pong', () => { ws.isAlive = true; });

      ws.on('close', () => {
        this.#clients.delete(ws);
      });

      ws.on('message', (raw: Buffer | string) => {
        let payload: unknown;
        try {
          payload = JSON.parse(raw.toString('utf8'));
        } catch {
          ws.send(JSON.stringify({ ok: false, type: 'error', error: 'Invalid JSON payload' }));
          return;
        }

        const data = payload as { type?: string; request?: TerminalCommandRequest };
        if (data.type !== 'exec' || data.request?.command == null) return;

        background(this.#exec.execute(data.request, session).then((result) => {
          ws.send(JSON.stringify({ ok: result.ok, type: 'exec:result', result }));
        }));
      });
    });

    // Heartbeat: encerra conexões que não responderam ao último ping.
    this.#heartbeatTimer = setInterval(() => {
      for (const ws of this.#clients) {
        if (!ws.isAlive) {
          ws.terminate();
          this.#clients.delete(ws);
          continue;
        }
        ws.isAlive = false;
        ws.ping();
      }
    }, HEARTBEAT_INTERVAL_MS);

    // unref() permite que o processo finalize sem esperar o timer.
    this.#heartbeatTimer.unref();
  }

  broadcast(json: Record<string, unknown>): void {
    const payload = JSON.stringify(json);
    for (const ws of this.#clients) {
      if (ws.readyState === WebSocket.OPEN) ws.send(payload);
    }
  }

  close(): Promise<void> {
    // Limpar o timer de heartbeat antes de fechar para evitar leak.
    if (this.#heartbeatTimer != null) {
      clearInterval(this.#heartbeatTimer);
      this.#heartbeatTimer = null;
    }

    // Fechar todos os clientes ativos.
    for (const ws of this.#clients) ws.terminate();
    this.#clients.clear();

    if (this.#wss == null) return Promise.resolve();
    const wss  = this.#wss;
    this.#wss  = null;
    return new Promise((resolve, reject) => {
      wss.close((err?: Error) => { if (err != null) { reject(err); } else { resolve(); } });
    });
  }

  #extractSession(req: IncomingMessage): string | undefined {
    const auth = req.headers['authorization'];
    if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
      return auth.slice('Bearer '.length).trim();
    }
    const cookie = req.headers['cookie'];
    if (typeof cookie !== 'string') return undefined;
    for (const part of cookie.split(';')) {
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) continue;
      const key = part.slice(0, eqIdx).trim();
      const val = part.slice(eqIdx + 1).trim();
      if (key === 'terminal_sid') return val;
    }
    return undefined;
  }
}