// Gateway Socket.IO do terminal da Íris.

import type { Server as HttpServer }   from 'node:http';
import type { Server as HttpsServer }  from 'node:https';
import { Server }                      from 'socket.io';
import type { Socket }                 from 'socket.io';
import type { CommandExecutionService, ExecChunk, ExecPayload } from '../execution/command-execution.service.js';
import type { SessionGrantService }    from '../security/session-grant.service.js';
import type { AuthService }            from '../security/auth.service.js';
import type { AuditService }           from '../observability/audit.service.js';
import { MediaStore }                  from './media-store.js';
import { background } from '../../../utils/background.js';

/** Mensagem WhatsApp estruturada para o dashboard em tempo real. */
export interface WhatsappMessage {
  readonly id:            string;
  readonly chatId:        string;
  readonly chatName:      string;
  readonly isGroup:       boolean;
  readonly senderId:      string;
  readonly senderName:    string;
  readonly body:          string;
  readonly mediaType:     string;
  readonly timestamp:     number;
  readonly fromMe:        boolean;
  /** Há mídia disponível em `/api/dashboard/media`. */
  readonly hasMedia?:     boolean | undefined;
  /** Mimetype da mídia (ex: 'image/jpeg', 'video/mp4', 'audio/ogg'). */
  readonly mediaMime?:    string | undefined;
  /** Nome do arquivo de documento. */
  readonly mediaFilename?: string | undefined;
  /** Mensagem citada (quoted reply) - estrutura resumida para o dashboard. */
  readonly quotedMsg?: {
    readonly id:         string;
    readonly senderId:   string;
    readonly senderName: string;
    readonly body:       string;
    readonly mediaType:  string;
  } | undefined;
  /** JIDs mencionados na mensagem. */
  readonly mentions?: readonly string[] | undefined;
  /** Chave completa (remoteJid + id + fromMe) - necessária para quoted send. */
  readonly key?: { readonly remoteJid: string; readonly id: string; readonly fromMe: boolean } | undefined;
}

/** Evento de comando recebido para o dashboard. */
export interface WhatsappCommandEvent {
  readonly command:   string;
  readonly senderId:  string;
  readonly chatId:    string;
  readonly timestamp: number;
}

export class SocketIoGateway {
  #io: Server | null = null;

  // Buffer circular de logs de sistema - clientes que reconectam recebem os últimos N logs
  readonly #logBuffer: string[] = [];
  readonly #maxLogs             = 500;

  // Buffer circular de mensagens WhatsApp por chatId - para o dashboard em tempo real
  readonly #msgBuffer:     Map<string, WhatsappMessage[]> = new Map();
  readonly #msgGlobal:     WhatsappMessage[]              = [];
  readonly media = new MediaStore();
  readonly #maxMsgsPerChat = 100;
  readonly #maxMsgsGlobal  = 500;
  readonly #maxChats       = 500;  // evita crescimento ilimitado em bots com muitos grupos

  readonly #sessions:   SessionGrantService;
  readonly #auth:       AuthService;
  readonly #exec:       CommandExecutionService;
  readonly #audit:      AuditService;
  #trustProxy:          boolean = true;

  constructor(
    sessions: SessionGrantService,
    auth:     AuthService,
    exec:     CommandExecutionService,
    audit:    AuditService,
  ) {
    this.#sessions = sessions;
    this.#auth     = auth;
    this.#exec     = exec;
    this.#audit    = audit;
  }

  /** Configurar trustProxy antes de attach. */
  setTrustProxy(trust: boolean): void {
    this.#trustProxy = trust;
  }

  attach(server: HttpServer | HttpsServer): void {
    if (this.#io != null) {
      // Re-usar engine existente para HTTP + HTTPS simultâneos
      this.#io.attach(server);
      return;
    }

    this.#io = new Server(server, {
      path: '/socket.io',
      cors: {
        origin:  process.env['NODE_ENV'] === 'production' ? false : '*',
        methods: ['GET', 'POST'],
      },
      // Aumentar timeout para comandos de longa duração
      pingTimeout: 60_000,
      pingInterval: 25_000,
    });

    this.#io.on('connection', (socket) => {
      // Extrair sessionId do cookie HttpOnly (enviado automaticamente no handshake)
      // com fallback para auth.sessionId (compatibilidade)
      const cookieHeader = socket.handshake.headers['cookie'] ?? '';
      const sessionId    = SocketIoGateway.#extractCookieSid(cookieHeader)
        ?? String(socket.handshake.auth['sessionId'] ?? '');

      const ip      = this.#resolveIp(socket);
      const session = this.#sessions.get(sessionId);
      const verifyIp = session?.boundIp === 'unbound' ? 'unbound' : ip;

      if (session == null || !this.#auth.verifySession(session, verifyIp)) {
        background(this.#audit.record('socket.connect', false, { ip, detail: 'invalid session or ip mismatch' }));
        socket.emit('error', { ok: false, error: 'Unauthorized' });
        socket.disconnect(true);
        return;
      }

      background(this.#audit.record('socket.connect', true, { subject: session.subject, ip }));

      // Enviar histórico ao reconectar para não perder contexto
      socket.emit('history', this.getRecentLogs());
      // Enviar buffer de mensagens WA recentes para o dashboard
      socket.emit('whatsapp:history', this.#msgGlobal.slice(-200));

      // Comando: execução com streaming de chunks
      socket.on('command', (payload: ExecPayload) => {
        // Validação mínima do payload
        if (typeof payload.command !== 'string' || payload.command.trim() === "") {
          socket.emit('chunk', { type: 'err', data: 'Comando vazio.\n', mode: payload.mode ?? 'shell' });
          socket.emit('result', { ok: false, stdout: '', stderr: 'Comando vazio.', exitCode: -1, mode: payload.mode ?? 'shell' });
          return;
        }

        // Sinalizar ao cliente que o comando foi recebido e está iniciando
        socket.emit('chunk', { type: 'out', data: '', mode: payload.mode ?? 'shell', starting: true });

        // ChunkCallback - cada pedaço de stdout/stderr/exit → emitir ao cliente imediatamente
        const onChunk = (chunk: ExecChunk): void => {
          socket.emit('chunk', chunk);
        };

        void this.#exec.execute(payload, session, onChunk).then((result) => {
          // Resultado final (resumo)
          socket.emit('result', result);
        }).catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          socket.emit('chunk', { type: 'err', data: msg + '\n', mode: payload.mode ?? 'shell' });
          socket.emit('result', {
            ok: false, stdout: '', stderr: msg, exitCode: -1,
            mode: payload.mode ?? 'shell',
          });
        });
      });

      // Stdin: enviar input a processo ativo
      // O cliente envia { pid, data } quando o usuário responde a um prompt interativo
      socket.on('stdin', (payload: { pid?: number; data?: string }) => {
        if (typeof payload.pid !== 'number' || typeof payload.data !== 'string') {
          socket.emit('error', { ok: false, error: 'stdin: pid e data são obrigatórios' });
          return;
        }
        const sent = this.#exec.sendInput(payload.pid, payload.data);
        if (!sent) {
          socket.emit('chunk', {
            type: 'err',
            data: `Processo PID ${payload.pid} não encontrado ou stdin fechado.\n`,
            mode: 'shell',
          });
        }
      });

      // Kill: encerrar processo ativo
      socket.on('kill', (payload: { pid?: number }) => {
        if (typeof payload.pid !== 'number') {
          socket.emit('error', { ok: false, error: 'kill: pid é obrigatório' });
          return;
        }
        const killed = this.#exec.killProcess(payload.pid);
        socket.emit('chunk', {
          type: killed ? 'out' : 'err',
          data: killed
            ? `Sinal enviado ao processo PID ${payload.pid}.\n`
            : `Processo PID ${payload.pid} não encontrado.\n`,
          mode: 'shell',
        });
      });

      socket.on('disconnect', () => {
        background(this.#audit.record('socket.disconnect', true, { subject: session.subject }));
      });
    });
  }

  /** Resolve IP respeitando trustProxy. */
  #resolveIp(socket: Socket): string {
    if (this.#trustProxy) {
      const xff = socket.handshake.headers['x-forwarded-for'];
      if (typeof xff === 'string' && xff.length > 0) return xff.split(',')[0]!.trim();
    }
    return socket.handshake.address;
  }

  /** Extrai terminal_sid do header Cookie. */
  static #extractCookieSid(cookie: string): string | undefined {
    for (const part of cookie.split(';')) {
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) continue;
      if (part.slice(0, eqIdx).trim() === 'terminal_sid') return part.slice(eqIdx + 1).trim();
    }
    return undefined;
  }

  /** Emite uma linha de log para todos os clientes e insere no buffer circular. */
  emitLog(line: string): void {
    if (this.#logBuffer.length >= this.#maxLogs) this.#logBuffer.shift();
    this.#logBuffer.push(line);
    void this.#io?.emit('log', line);
  }

  /** Emite uma mensagem WhatsApp estruturada para o dashboard em tempo real. */
  emitWhatsappMessage(msg: WhatsappMessage): void {
    // Buffer por chatId
    let chatBuf = this.#msgBuffer.get(msg.chatId);
    if (chatBuf == null) {
      // Evicta o chat mais antigo se o Map atingiu o limite
      if (this.#msgBuffer.size >= this.#maxChats) {
        const oldest = this.#msgBuffer.keys().next().value;
        if (oldest !== undefined) this.#msgBuffer.delete(oldest);
      }
      chatBuf = [];
      this.#msgBuffer.set(msg.chatId, chatBuf);
    }
    if (chatBuf.length >= this.#maxMsgsPerChat) chatBuf.shift();
    chatBuf.push(msg);

    // Buffer global (para reconstituir sidebar ao reconectar)
    if (this.#msgGlobal.length >= this.#maxMsgsGlobal) this.#msgGlobal.shift();
    this.#msgGlobal.push(msg);

    void this.#io?.emit('whatsapp:message', msg);
  }

  /** Emite evento de comando WhatsApp para o dashboard. */
  emitWhatsappCommand(evt: WhatsappCommandEvent): void {
    void this.#io?.emit('whatsapp:command', evt);
  }

  /** Retorna mensagens em buffer para um chatId específico. */
  getMessages(chatId: string, limit: number): WhatsappMessage[] {
    if (chatId === "") return this.#msgGlobal.slice(-limit);
    return (this.#msgBuffer.get(chatId) ?? []).slice(-limit);
  }

  /** Retorna mapa de chatId → última mensagem (para sidebar de preview). */
  getLastMessages(): { chatId: string; msg: WhatsappMessage }[] {
    const result: { chatId: string; msg: WhatsappMessage }[] = [];
    for (const [chatId, buf] of this.#msgBuffer.entries()) {
      const last = buf[buf.length - 1];
      if (last != null) result.push({ chatId, msg: last });
    }
    return result;
  }

  /** Retorna cópia imutável do buffer de logs. */
  getRecentLogs(): readonly string[] {
    return [...this.#logBuffer];
  }

  close(): Promise<void> {
    if (this.#io == null) return Promise.resolve();
    const io = this.#io;
    this.#io = null;
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    return new Promise(resolve => io.close(() => { resolve(); }));
  }
}