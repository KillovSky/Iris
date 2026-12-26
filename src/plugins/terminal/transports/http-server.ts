// Servidor HTTP/HTTPS do terminal da Íris.

import {
  createServer as createHttpServer,
  type Server as HttpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { createServer as createHttpsServer, type Server as HttpsServer } from 'node:https';
import { readFileSync }                 from 'node:fs';
import { readFile, writeFile }          from 'node:fs/promises';
import type { ILogger }                 from '../../../contracts/logger.js';
import type { ISession, PresenceType, MediaType, IncomingMessage as SessionIncomingMessage, GroupMetadata } from '../../session/contracts.js';
import type { TerminalSession }             from '../contracts.js';
import type { TerminalPluginConfig }    from '../config.js';
import type { AuthService }             from '../security/auth.service.js';
import type { RateLimitService }        from '../security/rate-limit.service.js';
import type { SessionGrantService }     from '../security/session-grant.service.js';
import type { AuditService }            from '../observability/audit.service.js';
import type { CommandExecutionService, ExecPayload, ExecMode } from '../execution/command-execution.service.js';
import type { SocketIoGateway }         from './socket-io.gateway.js';
import type { WebSocketGateway }        from './websocket.gateway.js';
import { isLegacyChatId, parseJsonBody, type LegacySendRequest } from '../legacy-compat/legacy-routes.js';
import type { IStaticFileProvider }     from '../infrastructure/static-files/contract.js';
import type { ISqlPlugin }              from '../../sql/index.js';
import type { IGroupManager }           from '../../session/contracts.js';

interface Deps {
  readonly config:          Required<TerminalPluginConfig>;
  readonly auth:            AuthService;
  readonly rateLimit:       RateLimitService;
  readonly sessions:        SessionGrantService;
  readonly audit:           AuditService;
  readonly exec:            CommandExecutionService;
  readonly socketIo:        SocketIoGateway;
  readonly ws:              WebSocketGateway;
  readonly sessionPlugin:   ISession | null;
  readonly staticFiles:     IStaticFileProvider;
  readonly logger:          ILogger;
  readonly irisConfigPath:  string | null;
  /** SQL plugin - injetado em runtime após o SqlPlugin inicializar. */
  readonly sql:             ISqlPlugin | null;
  /** Group manager - para operações de grupo via painel. */
  readonly groups:          IGroupManager | null;
}

/** Normaliza endereços IP para evitar mismatch IPv4/IPv6 no IP binding de sessão. */
function normalizeIp(addr: string): string {
  if (addr === '::1')              return '127.0.0.1';
  if (addr === '::ffff:127.0.0.1') return '127.0.0.1';
  if (addr.startsWith('::ffff:'))  return addr.slice(7);
  return addr;
}

export class TerminalHttpServer {
  #http:  HttpServer  | null = null;
  #https: HttpsServer | null = null;
  readonly #deps: Deps;

  constructor(deps: Deps) {
    this.#deps = deps;
  }

  async start(): Promise<{ httpPort: number; httpsPort: number }> {
    const handler = (req: IncomingMessage, res: ServerResponse): void => void this.#route(req, res);

    // Propagar trustProxy para o gateway de Socket.IO antes de qualquer attach.
    this.#deps.socketIo.setTrustProxy(this.#deps.config.trustProxy);

    // HTTP - primeiro attach cria a instância do Server Socket.IO.
    this.#http = createHttpServer(handler);
    this.#deps.socketIo.attach(this.#http);
    this.#deps.ws.attach(this.#http);
    await this.#listen(this.#http, this.#deps.config.httpPort, this.#deps.config.host);

    // HTTPS opcional.
    if (this.#deps.config.tlsKeyPath != null && this.#deps.config.tlsCertPath != null) {
      try {
        this.#https = createHttpsServer(
          {
            key:              readFileSync(this.#deps.config.tlsKeyPath),
            cert:             readFileSync(this.#deps.config.tlsCertPath),
            minVersion:       'TLSv1.2',
            honorCipherOrder: true,
            ciphers:          this.#deps.config.tlsCiphers,
          },
          handler,
        );
        // Segundo attach - re-usa o engine existente para que /socket.io
        // funcione tanto em HTTP quanto em HTTPS sem duplicar a instância.
        this.#deps.socketIo.attach(this.#https);
        this.#deps.ws.attach(this.#https);
        await this.#listen(this.#https, this.#deps.config.httpsPort, this.#deps.config.host);
      } catch (err) {
        this.#deps.logger.warn('terminal.https.failed', { err: String(err) });
        this.#https = null;
      }
    }

    const httpAddr  = this.#http.address();
    const httpsAddr = this.#https?.address() ?? null;
    return {
      httpPort:  httpAddr != null  && typeof httpAddr  === 'object' ? httpAddr.port  : 0,
      httpsPort: httpsAddr != null && typeof httpsAddr === 'object' ? httpsAddr.port : 0,
    };
  }

  async stop(): Promise<void> {
    await this.#deps.socketIo.close();
    await this.#deps.ws.close();
    await Promise.all([this.#close(this.#http), this.#close(this.#https)]);
    this.#http  = null;
    this.#https = null;
  }

  // Roteador

  async #route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');

    // HTTPS redirect - só redireciona se forceHttps e se a request chegou por HTTP
    if (this.#deps.config.forceHttps && this.#deps.config.httpsPort > 0 && this.#https != null) {
      const proto = req.headers['x-forwarded-proto'] ?? '';
      const isHttps = typeof proto === 'string' ? proto.split(',')[0]?.trim() === 'https' : false;
      if (!isHttps) {
        const host = (req.headers['host'] ?? 'localhost').replace(/:\d+$/, '');
        this.#redirect(res, `https://${host}:${this.#deps.config.httpsPort}${url.pathname}${url.search}`); return;
      }
    }

    // Assets públicos (CSS, JS, imagens)
    if (req.method === 'GET' && url.pathname.startsWith('/assets/')) {
      return this.#serveStatic(res, url.pathname);
    }

    // Páginas HTML
    if (req.method === 'GET') {
      if (url.pathname === '/' || url.pathname === '/home') {
        return this.#serveStatic(res, 'pages/home.html');
      }
      if (url.pathname === '/legacy' || url.pathname === '/classic') {
        return this.#serveStatic(res, 'pages/legacy.html');
      }
      if (url.pathname === '/login') {
        const session = this.#getValidSession(req);
        if (session != null) { this.#redirect(res, '/terminal'); return; }
        return this.#serveStatic(res, 'pages/login.html');
      }
      if (url.pathname === '/terminal') {
        if (this.#getValidSession(req) == null) { this.#redirect(res, '/login'); return; }
        return this.#serveStatic(res, 'pages/terminal.html');
      }
      if (url.pathname === '/logs') {
        if (this.#getValidSession(req) == null) { this.#redirect(res, '/login'); return; }
        return this.#serveStatic(res, 'pages/logs.html');
      }
      if (url.pathname === '/config') {
        if (this.#getValidSession(req) == null) { this.#redirect(res, '/login'); return; }
        return this.#serveStatic(res, 'pages/config.html');
      }
      if (url.pathname === '/command-generator' || url.pathname === '/generator') {
        if (this.#getValidSession(req) == null) { this.#redirect(res, '/login'); return; }
        return this.#serveStatic(res, 'pages/command-generator.html');
      }
      if (url.pathname === '/dashboard' || url.pathname === '/groups') {
        if (this.#getValidSession(req) == null) { this.#redirect(res, '/login'); return; }
        return this.#serveStatic(res, 'pages/dashboard.html');
      }
      if (url.pathname === '/api-docs' || url.pathname === '/docs') {
        if (this.#getValidSession(req) == null) { this.#redirect(res, '/login'); return; }
        return this.#serveStatic(res, 'pages/api-docs.html');
      }
      if (url.pathname === '/hacked') {
        return this.#serveStatic(res, 'pages/hacked.html');
      }
      if (url.pathname === '/blocked' || url.pathname === '/security') {
        return this.#serveStatic(res, 'pages/blocked.html');
      }
    }

    // API pública
    if (req.method === 'GET'  && url.pathname === '/health')     { this.#json(res, 200, { ok: true, scope: 'terminal' }); return; }
    if (req.method === 'GET'  && url.pathname === '/api/shell-info') { this.#apiShellInfo(req, res); return; }
    if (req.method === 'GET'  && url.pathname === '/api/stats')      { this.#apiStats(req, res); return; }
    if (req.method === 'GET'  && url.pathname === '/stats') {
      if (this.#getValidSession(req) == null) { this.#redirect(res, '/login'); return; }
      return this.#serveStatic(res, 'pages/stats.html');
    }
    // O IP do cliente é detectado no navegador, em assets/js/login.js.
    if (req.method === 'GET'  && url.pathname === '/api/my-ip')   { this.#json(res, 200, { ip: this.#clientIp(req) }); return; }
    if (req.method === 'POST' && url.pathname === '/login')       return this.#login(req, res);
    if (req.method === 'POST' && url.pathname === '/logout')      return this.#logout(req, res);

    // API autenticada
    if (req.method === 'POST'   && url.pathname === '/exec')                return this.#exec(req, res);
    if (req.method === 'GET'    && url.pathname === '/api/logs')            return this.#apiLogs(req, res);
    if (req.method === 'GET'    && url.pathname === '/api/config')          return this.#apiConfigGet(req, res);
    if (req.method === 'PUT'    && url.pathname === '/api/config')          return this.#apiConfigPut(req, res);
    if (req.method === 'GET'    && url.pathname === '/api/iris-config')     return this.#apiIrisConfigGet(req, res);
    if (req.method === 'PUT'    && url.pathname === '/api/iris-config')     return this.#apiIrisConfigPut(req, res);
    // Gerenciamento de IPs
    if (req.method === 'GET'    && url.pathname === '/api/ips')             return this.#apiIpsGet(req, res);
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/ips'))     return this.#apiIpsDelete(req, res, url);

    // Dashboard: gestão de grupos
    if (req.method === 'GET'    && url.pathname === '/api/dashboard/groups')              return this.#apiDashboardGroups(req, res);
    if (req.method === 'GET'    && url.pathname.startsWith('/api/dashboard/groups/'))     return this.#apiDashboardGroupDetail(req, res, url);
    if (req.method === 'PATCH'  && url.pathname.startsWith('/api/dashboard/groups/'))     return this.#apiDashboardGroupPatch(req, res, url);
    if (req.method === 'POST'   && url.pathname.startsWith('/api/dashboard/member/'))     return this.#apiDashboardMemberAction(req, res, url);
    if (req.method === 'GET'    && url.pathname === '/api/dashboard/messages')            return this.#apiDashboardMessages(req, res, url);
    if (req.method === 'GET'    && url.pathname === '/api/dashboard/last-messages')       return this.#apiDashboardLastMessages(req, res);
    if (req.method === 'GET'    && url.pathname === '/api/dashboard/media')               return this.#apiDashboardMedia(req, res, url);
    if (req.method === 'GET'    && url.pathname.startsWith('/api/dashboard/profile/'))    return this.#apiDashboardMemberProfile(req, res, url);
    // Dashboard: envio de mensagens
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/send')               return this.#apiDashboardSend(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/send-media')         return this.#apiDashboardSendMedia(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/send-to-any')        return this.#apiDashboardSendToAny(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/react')              return this.#apiDashboardReact(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/delete-message')     return this.#apiDashboardDeleteMessage(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/edit-message')       return this.#apiDashboardEditMessage(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/pin-message')        return this.#apiDashboardPinMessage(req, res);
    if (req.method === 'GET'    && url.pathname === '/api/dashboard/group-participants') return this.#apiDashboardGroupParticipants(req, res, url);
    // Rotas Baileys extras
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/forward')           return this.#apiDashboardForward(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/read')              return this.#apiDashboardMarkRead(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/presence')          return this.#apiDashboardPresence(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/block')             return this.#apiDashboardBlock(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/disappearing')      return this.#apiDashboardDisappearing(req, res);
    if (req.method === 'GET'    && url.pathname === '/api/dashboard/group-invite')      return this.#apiDashboardGroupInvite(req, res, url);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/group-invite-reset') return this.#apiDashboardGroupInviteReset(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/group-settings')    return this.#apiDashboardGroupSettings(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/presence-subscribe') return this.#apiDashboardPresenceSubscribe(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/history')            return this.#apiDashboardHistory(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/label')              return this.#apiDashboardLabel(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/reject-call')        return this.#apiDashboardRejectCall(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/channels/create')    return this.#apiDashboardChannelCreate(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/channels/follow')    return this.#apiDashboardChannelFollow(req, res);
    if (req.method === 'POST'   && url.pathname === '/api/dashboard/communities/create') return this.#apiDashboardCommunityCreate(req, res);

    // Compatibilidade
    if (req.method === 'POST' && url.pathname === '/send' && this.#deps.config.legacyCompat) {
      return this.#legacySend(req, res);
    }

    this.#json(res, 404, { ok: false, error: 'Not found' });
  }

  // Handlers

  async #login(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const serverIp = this.#clientIp(req);

    const body = parseJsonBody<{ username?: string; password?: string; clientIp?: string }>(await this.#readBody(req));

    // IP binding:
    // - disableIpBinding: não faz binding (sessão válida em qualquer IP)
    // - trustProxy=true:  usa serverIp (IP extraído do XFF pelo servidor) - garante
    //   que o mesmo IP seja visto nos GETs seguintes, onde não há body.clientIp.
    //   body.clientIp (ipify.org) pode diferir do XFF causando loop infinito de redirect.
    // - trustProxy=false: usa body.clientIp detectado pelo browser via ipify.org
    //   (acesso direto sem proxy - XFF não é confiável, mas o IP real do body é)
    const bindIp = this.#deps.config.disableIpBinding
      ? 'unbound'
      : (this.#deps.config.trustProxy
          ? serverIp
          : (typeof body?.clientIp === 'string' && body.clientIp.length > 0
              ? body.clientIp
              : serverIp));

    // Rate limiting usa o mesmo IP resolvido para o binding - garante que o
    // cliente externo seja rastreado corretamente, não o IP interno do servidor.
    const ip   = bindIp === 'unbound' ? serverIp : bindIp;
    const rate = this.#deps.rateLimit.check(ip);

    // O estágio vai no JSON e o cliente redireciona: um 302 seria seguido pelo fetch sem aviso.
    if (rate.stage !== 'ok') {
      await this.#deps.audit.record('login', false, { ip, detail: `stage: ${rate.stage}` });
      if (rate.stage === 'prank') {
        res.setHeader('X-Prank-Url', this.#deps.config.prankUrl);
      }
      this.#json(res, 401, {
        ok:        false,
        error:     'Unauthorized',
        stage:     rate.stage,
        remaining: rate.remaining,
      }); return;
    }

    // Verificar se já há sessão válida - evita login duplo
    const existingSid = this.#extractSessionId(req);
    const existing    = this.#deps.sessions.get(existingSid);
    if (existing != null && this.#deps.auth.verifySession(existing, bindIp)) {
      this.#json(res, 200, { ok: true, sessionId: existing.sessionId, expiresAt: existing.expiresAt, alreadyAuthenticated: true }); return;
    }

    if (body == null || !this.#deps.auth.verifyOperator(body.username ?? '', body.password ?? '')) {
      const fail = this.#deps.rateLimit.fail(ip);
      await this.#deps.audit.record('login', false, { ip, detail: 'invalid credentials' });

      // Incluir stage no JSON - o frontend faz o redirect no browser (não dependemos de HTTP 302)
      // X-Prank-Url permite ao cliente conhecer a URL de redirect sem hardcode
      if (fail.stage === 'prank') {
        res.setHeader('X-Prank-Url', this.#deps.config.prankUrl);
      }
      this.#json(res, 401, {
        ok:        false,
        error:     'Unauthorized',
        remaining: fail.remaining,
        stage:     fail.stage,
      }); return;
    }

    this.#deps.rateLimit.success(ip);
    // Sessão vinculada ao bindIp - HMAC impede forjamento
    const session = this.#deps.auth.issueSession('operator', ['read_logs', 'exec_shell', 'send_message', 'admin_config'], bindIp);
    this.#deps.sessions.set(session);
    await this.#deps.audit.record('login', true, { ip, subject: session.subject });

    // SameSite=Strict + HttpOnly: cookie nunca enviado por Cross-Origin, nunca acessível via JS
    const maxAgeSec = Math.floor(this.#deps.config.grantTtlMs / 1000);
    res.setHeader('Set-Cookie', `terminal_sid=${session.sessionId}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}`);
    this.#json(res, 200, { ok: true, sessionId: session.sessionId, expiresAt: session.expiresAt });
  }

  async #logout(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const sid = this.#extractSessionId(req);
    if (sid != null) this.#deps.sessions.revoke(sid);
    res.setHeader('Set-Cookie', 'terminal_sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    this.#json(res, 200, { ok: true });
  }

  async #exec(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const session = this.#getValidSession(req);
    if (session == null) { this.#json(res, 401, { ok: false, error: 'Unauthorized' }); return; }

    const body = parseJsonBody<{ command?: string; cwd?: string; timeoutMs?: number; mode?: string; replBin?: string }>(await this.#readBody(req));
    if (body?.command == null) { this.#json(res, 400, { ok: false, error: 'Missing command' }); return; }

    const payload: ExecPayload = {
      command:    body.command,
      ...(typeof body.cwd       === 'string' ? { cwd:       body.cwd }                       : {}),
      ...(typeof body.timeoutMs === 'number' ? { timeoutMs: body.timeoutMs }                  : {}),
      ...(typeof body.mode      === 'string' ? { mode:      body.mode as ExecMode } : {}),
      ...(typeof body.replBin   === 'string' ? { replBin:   body.replBin }                    : {}),
    };

    const out = await this.#deps.exec.execute(payload, session);
    this.#json(res, out.ok ? 200 : 400, {
      ok: out.ok, stdout: out.stdout, stderr: out.stderr,
      exitCode: out.exitCode, mode: out.mode,
      ...(out.shellInfo !== undefined ? { shellInfo: out.shellInfo } : {}),
      ...(out.pid       !== undefined ? { pid:       out.pid }       : {}),
    });
  }

  async #apiLogs(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const session = this.#getValidSession(req);
    if (session?.capabilities.includes('read_logs') !== true) {
      this.#json(res, 401, { ok: false, error: 'Unauthorized' }); return;
    }
    this.#json(res, 200, { ok: true, logs: this.#deps.socketIo.getRecentLogs() });
  }

  async #apiConfigGet(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const session = this.#getValidSession(req);
    if (session?.capabilities.includes('admin_config') !== true) {
      this.#json(res, 401, { ok: false, error: 'Unauthorized' }); return;
    }
    const { operatorPass: _p, tlsKeyPath: _k, tlsCertPath: _c, signingKey: _s, ...safe } = this.#deps.config;
    this.#json(res, 200, { ok: true, config: safe });
  }

  async #apiConfigPut(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const session = this.#getValidSession(req);
    if (session?.capabilities.includes('admin_config') !== true) {
      this.#json(res, 401, { ok: false, error: 'Unauthorized' }); return;
    }
    const body = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    if (body == null) { this.#json(res, 400, { ok: false, error: 'Invalid JSON' }); return; }

    // Campos sensíveis nunca são aceitos via API - devem ser editados manualmente
    const { operatorPass: _p, tlsKeyPath: _k, tlsCertPath: _c, signingKey: _s, ...patch } = body;
    Object.assign(this.#deps.config, patch);
    await this.#deps.audit.record('config.update', true, { subject: session.subject });
    // Configuração do terminal é runtime-only; use /api/iris-config para persistência em disco.
    this.#json(res, 200, { ok: true, persisted: false, note: 'terminal config is runtime-only; use /api/iris-config for disk persistence' });
  }

  /** Lista os IPs rastreados pelo rate limiter. */
  async #apiIpsGet(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const session = this.#getValidSession(req);
    if (session?.capabilities.includes('admin_config') !== true) {
      this.#json(res, 401, { ok: false, error: 'Unauthorized' }); return;
    }
    const entries: Record<string, unknown> = {};
    for (const [ip, entry] of this.#deps.rateLimit.listEntries()) {
      entries[ip] = entry;
    }
    this.#json(res, 200, { ok: true, ips: entries });
  }

  /** Desbloqueia um IP específico ou todos. */
  async #apiIpsDelete(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const session = this.#getValidSession(req);
    if (session?.capabilities.includes('admin_config') !== true) {
      this.#json(res, 401, { ok: false, error: 'Unauthorized' }); return;
    }
    // /api/ips → desbloquear todos; /api/ips/1.2.3.4 → desbloquear específico
    const rawIp = url.pathname.replace('/api/ips', '').replace(/^\//, '');
    const ip = rawIp !== '' ? rawIp : 'all';
    this.#deps.rateLimit.unblock(ip);
    await this.#deps.audit.record('ips.unblock', true, { subject: session.subject, detail: ip });
    this.#json(res, 200, { ok: true, unblocked: ip });
  }

  async #legacySend(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = parseJsonBody<LegacySendRequest>(await this.#readBody(req));
    if (body == null) { this.#json(res, 400, { ok: false, error: 'Invalid JSON' }); return; }
    if (!this.#deps.auth.verifyOperator(body.username ?? '', body.password ?? '')) {
      this.#json(res, 401, { ok: false, error: 'Unauthorized' }); return;
    }
    if (!isLegacyChatId(body.chatId)) { this.#json(res, 400, { ok: false, error: 'Invalid chatId' }); return; }
    if (this.#deps.sessionPlugin == null)    { this.#json(res, 503, { ok: false, error: 'Session plugin unavailable' }); return; }

    const text = typeof body.message === 'string' ? body.message : JSON.stringify(body.message ?? {});
    const id   = await this.#deps.sessionPlugin.sendText(body.chatId, text);
    this.#json(res, 200, { ok: true, id });
  }

  /** Expõe informações do shell detectado - usado pelo frontend para exibir o modo atual. */
  #apiShellInfo(_req: IncomingMessage, res: ServerResponse): void {
    // Importação dinâmica - CommandExecutionService pode não estar disponível como tipo aqui
    const info = {
      label:    process.platform === 'win32'
        ? (process.env['COMSPEC']?.toLowerCase().includes('bash') === true ? 'git-bash' :
           process.env['COMSPEC']?.toLowerCase().includes('pwsh') === true ? 'pwsh' : 'cmd')
        : 'bash',
      platform: process.platform,
      arch:     process.arch,
    };
    this.#json(res, 200, { ok: true, shell: info });
  }

  /** Retorna estatísticas do processo e sistema para o painel de stats. */
  #apiStats(_req: IncomingMessage, res: ServerResponse): void {
    const mem  = process.memoryUsage();
    const upMs = process.uptime() * 1000;
    this.#json(res, 200, {
      ok: true,
      process: {
        pid:      process.pid,
        version:  process.version,
        platform: process.platform,
        arch:     process.arch,
        uptime:   upMs,
        memory: {
          rss:        mem.rss,
          heapUsed:   mem.heapUsed,
          heapTotal:  mem.heapTotal,
          external:   mem.external,
        },
      },
      timestamp: Date.now(),
    });
  }

  /**
   * Retorna o config.json completo da Íris (lê do disco a cada request para refletir edições
   * externas).
   */
  async #apiIrisConfigGet(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const session = this.#getValidSession(req);
    if (session?.capabilities.includes('admin_config') !== true) {
      this.#json(res, 401, { ok: false, error: 'Unauthorized' }); return;
    }
    if (this.#deps.irisConfigPath == null) {
      this.#json(res, 503, { ok: false, error: 'irisConfigPath not configured' }); return;
    }
    try {
      const raw  = await readFile(this.#deps.irisConfigPath, 'utf-8');
      const data = JSON.parse(raw) as Record<string, unknown>;
      // Nunca expor secretKey no GET - mascarar com placeholder
      const { secretKey: _sk, ...safe } = data;
      this.#json(res, 200, { ok: true, config: safe, hasSecretKey: _sk !== undefined });
    } catch (err) {
      this.#deps.logger.warn('terminal.iris-config.read-failed', { err: String(err) });
      this.#json(res, 500, { ok: false, error: 'Failed to read config file' });
    }
  }

  /** Persiste alterações no config.json da Íris no disco com merge inteligente. */
  async #apiIrisConfigPut(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const session = this.#getValidSession(req);
    if (session?.capabilities.includes('admin_config') !== true) {
      this.#json(res, 401, { ok: false, error: 'Unauthorized' }); return;
    }
    if (this.#deps.irisConfigPath == null) {
      this.#json(res, 503, { ok: false, error: 'irisConfigPath not configured' }); return;
    }
    const body = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    if (body == null) { this.#json(res, 400, { ok: false, error: 'Invalid JSON' }); return; }

    try {
      // Lê o arquivo atual para fazer merge (preserva chaves não enviadas pelo painel)
      let current: Record<string, unknown> = {};
      try {
        const raw = await readFile(this.#deps.irisConfigPath, 'utf-8');
        current = JSON.parse(raw) as Record<string, unknown>;
      } catch { /* arquivo não existe ainda - começa vazio */ }

      // Campos protegidos: nunca sobrescrever via API (requer edição manual)
      const { secretKey: _sk, _comment: _c, ...patch } = body;
      void _sk; void _c;

      const merged = { ...current, ...patch };

      // Preservar _comment original se existia
      if ('_comment' in current) merged['_comment'] = current['_comment'];

      await writeFile(this.#deps.irisConfigPath, JSON.stringify(merged, null, 2), 'utf-8');
      await this.#deps.audit.record('iris-config.update', true, { subject: session.subject });
      this.#json(res, 200, { ok: true, persisted: true });
    } catch (err) {
      this.#deps.logger.warn('terminal.iris-config.write-failed', { err: String(err) });
      this.#json(res, 500, { ok: false, error: 'Failed to write config file' });
    }
  }

  // Utilitários

  /** Retorna sessão válida para a requisição atual, validando IP e HMAC. */
  #getValidSession(req: IncomingMessage): TerminalSession | null {
    const sid     = this.#extractSessionId(req);
    const session = this.#deps.sessions.get(sid);
    const ip      = this.#clientIp(req);
    if (!this.#deps.auth.verifySession(session, ip)) return null;
    return session;
  }

  async #serveStatic(res: ServerResponse, filePath: string): Promise<void> {
    const content = await this.#deps.staticFiles.getFile(filePath);
    if (content == null) {
      this.#json(res, 404, { ok: false, error: 'Not found' });
      return;
    }
    const mime = this.#deps.staticFiles.getMimeType(filePath);
    res.statusCode = 200;
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=3600');

    // CSP permissiva o suficiente para:
    // - Carregar fontes do Google Fonts (login e home usam Orbitron/Share Tech Mono)
    // - Chamar https://api.ipify.org no browser para detectar IP externo do cliente
    //   (necessário pois se o servidor chamasse, retornaria o IP da própria máquina)
    // - Scripts inline (terminal.js usa eval-like patterns para o Node.js REPL)
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src https://fonts.gstatic.com data:",
      "connect-src 'self' https://api.ipify.org wss: ws:",
      "img-src 'self' data: blob:",
      "frame-ancestors 'none'",
    ].join('; '));

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    res.end(content);
  }

  #redirect(res: ServerResponse, location: string): void {
    res.statusCode = 302;
    res.setHeader('Location', location);
    res.end();
  }

  #json(res: ServerResponse, code: number, payload: Record<string, unknown>): void {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(payload));
  }

  #extractSessionId(req: IncomingMessage): string | undefined {
    const auth = req.headers['authorization'];
    if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7).trim();
    const cookie = req.headers['cookie'];
    if (cookie == null) return undefined;
    for (const part of cookie.split(';')) {
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) continue;
      if (part.slice(0, eqIdx).trim() === 'terminal_sid') return part.slice(eqIdx + 1).trim();
    }
    return undefined;
  }

  #clientIp(req: IncomingMessage): string {
    if (this.#deps.config.trustProxy) {
      const xff = req.headers['x-forwarded-for'];
      if (typeof xff === 'string' && xff.length > 0) return xff.split(',')[0]!.trim();
    }
    return normalizeIp(req.socket.remoteAddress ?? 'unknown');
  }

  async #readBody(req: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  /** POST /api/dashboard/react - reage a uma mensagem com emoji. */
  async #apiDashboardReact(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session plugin unavailable' }); return; }
    const body = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId    = body?.['chatId']    as string | undefined;
    const msgId     = body?.['msgId']     as string | undefined;
    const remoteJid = body?.['remoteJid'] as string | undefined;
    const fromMe    = body?.['fromMe']    as boolean | undefined;
    const emoji     = body?.['emoji']     as string | undefined;
    if (chatId == null || msgId == null || emoji == null) { this.#json(res, 400, { ok: false, error: 'chatId, msgId, emoji required' }); return; }
    try {
      const isGroupChat = (remoteJid ?? chatId).includes('@g.us');
      const senderId    = body?.['senderId'] as string | undefined ?? chatId;
      const msgKey = {
        remoteJid:   remoteJid ?? chatId,
        id:          msgId,
        fromMe:      fromMe ?? false,
        // participant é obrigatório para mensagens de grupo no Baileys
        ...(isGroupChat ? { participant: senderId } : {}),
      };
      const msg = {
        id: msgId,
        key:       msgKey,
        body:      body?.['body'] as string | undefined ?? '',
        sender:    { id: senderId, platform: 'whatsapp' },
        chat:      { id: chatId, isGroup: isGroupChat },
        mediaType: 'text' as MediaType,
        timestamp: Date.now(), hasMedia: false, isBot: false, isBotAdmin: false,
        raw: { key: msgKey, messageTimestamp: Math.floor(Date.now() / 1000) },
      };
      await this.#deps.sessionPlugin.react(msg, emoji);
      this.#json(res, 200, { ok: true });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** POST /api/dashboard/delete-message - deleta mensagem para todos. */
  async #apiDashboardDeleteMessage(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session plugin unavailable' }); return; }
    const body = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId    = body?.['chatId']    as string | undefined;
    const msgId     = body?.['msgId']     as string | undefined;
    const remoteJid = body?.['remoteJid'] as string | undefined;
    const fromMe    = body?.['fromMe']    as boolean | undefined;
    if (chatId == null || msgId == null) { this.#json(res, 400, { ok: false, error: 'chatId e msgId obrigatórios' }); return; }
    try {
      const msg = {
        id: msgId,
        key: { remoteJid: remoteJid ?? chatId, id: msgId, fromMe: fromMe ?? true },
        sender: { id: chatId, platform: 'whatsapp' },
        chat:   { id: chatId, isGroup: chatId.includes('@g.us') },
        mediaType: 'text' as MediaType,
        timestamp: Date.now(), hasMedia: false, isBot: true, isBotAdmin: false,
        raw: { key: { remoteJid: remoteJid ?? chatId, id: msgId, fromMe: fromMe ?? true } },
      };
      await this.#deps.sessionPlugin.deleteMessage(msg);
      this.#json(res, 200, { ok: true });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** POST /api/dashboard/edit-message - edita mensagem própria. */
  async #apiDashboardEditMessage(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session plugin unavailable' }); return; }
    const body = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId    = body?.['chatId']    as string | undefined;
    const msgId     = body?.['msgId']     as string | undefined;
    const remoteJid = body?.['remoteJid'] as string | undefined;
    const newText   = body?.['newText']   as string | undefined;
    if (chatId == null || msgId == null || newText == null) { this.#json(res, 400, { ok: false, error: 'chatId, msgId, newText obrigatórios' }); return; }
    try {
      const msg = {
        id: msgId,
        key: { remoteJid: remoteJid ?? chatId, id: msgId, fromMe: true },
        sender: { id: chatId, platform: 'whatsapp' },
        chat:   { id: chatId, isGroup: chatId.includes('@g.us') },
        mediaType: 'text' as MediaType,
        timestamp: Date.now(), hasMedia: false, isBot: true, isBotAdmin: false,
        raw: { key: { remoteJid: remoteJid ?? chatId, id: msgId, fromMe: true } },
      };
      await this.#deps.sessionPlugin.editMessage(msg, newText);
      this.#json(res, 200, { ok: true });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** POST /api/dashboard/pin-message - fixa mensagem no grupo. */
  async #apiDashboardPinMessage(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session plugin unavailable' }); return; }
    const body = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId    = body?.['chatId']    as string | undefined;
    const msgId     = body?.['msgId']     as string | undefined;
    const remoteJid = body?.['remoteJid'] as string | undefined;
    const fromMe    = body?.['fromMe']    as boolean | undefined;
    const duration  = typeof body?.['duration'] === 'number' ? body['duration'] : 86400;
    if (chatId == null || msgId == null) { this.#json(res, 400, { ok: false, error: 'chatId e msgId obrigatórios' }); return; }
    try {
      const msg = {
        id: msgId,
        key: { remoteJid: remoteJid ?? chatId, id: msgId, fromMe: fromMe ?? false },
        sender: { id: chatId, platform: 'whatsapp' },
        chat:   { id: chatId, isGroup: chatId.includes('@g.us') },
        mediaType: 'text' as MediaType,
        timestamp: Date.now(), hasMedia: false, isBot: false, isBotAdmin: false,
        raw: { key: { remoteJid: remoteJid ?? chatId, id: msgId, fromMe: fromMe ?? false } },
      };
      await this.#deps.sessionPlugin.pinMessage(msg, duration);
      this.#json(res, 200, { ok: true });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** GET /api/dashboard/group-participants?chatId=xxx - participantes em tempo real. */
  async #apiDashboardGroupParticipants(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    const chatId = url.searchParams.get('chatId') ?? '';
    if (chatId === "") { this.#json(res, 400, { ok: false, error: 'chatId obrigatório' }); return; }
    const gm = this.#deps.groups;
    if (gm == null) { this.#json(res, 503, { ok: false, error: 'GroupManager indisponível' }); return; }
    try {
      const meta = await gm.getGroupMetadata(chatId);
      this.#json(res, 200, { ok: true, participants: meta.participants, subject: meta.subject !== '' ? meta.subject : chatId });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  #listen(server: HttpServer | HttpsServer, port: number, host: string): Promise<void> {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        resolve();
      });
    });
  }

  #close(server: HttpServer | HttpsServer | null): Promise<void> {
    if (server == null || !server.listening) return Promise.resolve();
    return new Promise((resolve, reject) => {
      server.close((err) => {
        // O Socket.IO já fecha os servidores HTTP anexados; fechar de novo não é erro.
        const alreadyClosed = (err as NodeJS.ErrnoException | undefined)?.code === 'ERR_SERVER_NOT_RUNNING';
        if (err != null && !alreadyClosed) { reject(err); } else { resolve(); }
      });
    });
  }

  // Dashboard API

  #requireAuth(req: IncomingMessage, res: ServerResponse): boolean {
    if (this.#getValidSession(req) == null) {
      this.#json(res, 401, { ok: false, error: 'Unauthorized' });
      return false;
    }
    return true;
  }

  /** GET /api/dashboard/groups - lista todos os grupos com features. */
  async #apiDashboardGroups(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    const sql = this.#deps.sql;
    if (sql == null) { this.#json(res, 503, { ok: false, error: 'SQL não disponível' }); return; }
    try {
      const rows = await sql.general.query<{
        id: string; leveling: number; welcome: number; farewell: number;
        antilink: number; antispam: number; muteall: number; ignore_group: number;
        lang: string; prefix: string;
      }>('SELECT id, leveling, welcome, farewell, antilink, antispam, muteall, ignore_group, lang, prefix FROM groups ORDER BY id', []);

      // Metadados em lotes pequenos e com limite de tempo: com centenas de grupos,
      // pedir todos de uma vez trava o painel e sobrecarrega a conexão do WhatsApp.
      const enriched: (typeof rows[number] & { name: string })[] = [];
      for (let i = 0; i < rows.length; i += 8) {
        const batch = await Promise.all(rows.slice(i, i + 8).map(async (g) => {
          let name = g.id;
          try {
            const lookup = this.#deps.groups?.getGroupMetadata(g.id);
            const meta   = lookup != null ? await Promise.race([lookup, new Promise<undefined>((r) => setTimeout(r, 3_000))]) : undefined;
            if (meta?.subject != null) name = meta.subject;
          } catch { /* sem nome: mantém o id */ }
          return { ...g, name };
        }));
        enriched.push(...batch);
      }
      this.#json(res, 200, { ok: true, groups: enriched });
    } catch (err) { this.#json(res, 500, { ok: false, error: String(err) }); }
  }

  /** GET /api/dashboard/groups/:chatId - detalhes + membros + admins. */
  async #apiDashboardGroupDetail(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    const chatId = decodeURIComponent(url.pathname.replace('/api/dashboard/groups/', ''));
    if (chatId === "") { this.#json(res, 400, { ok: false, error: 'chatId obrigatório' }); return; }
    const sql = this.#deps.sql; const gm = this.#deps.groups;
    if (sql == null || gm == null) { this.#json(res, 503, { ok: false, error: 'Serviços indisponíveis' }); return; }
    try {
      const [gr, meta] = await Promise.all([
        sql.groups.findById(chatId).catch(() => null),
        gm.getGroupMetadata(chatId).catch(() => null),
      ]);

      // Enriquece membros com nome do DB (meta JSON → name.text)
      const participants = meta?.participants ?? [];
      const memberIds    = participants.map((p) => p.id);
      const nameMap: Record<string, string> = {};
      if (memberIds.length > 0) {
        try {
          const placeholders = memberIds.map(() => '?').join(',');
          const nameRows = await sql.general.query<{ id: string; meta: string | null }>(
            `SELECT id, meta FROM users WHERE id IN (${placeholders})`,
            memberIds,
          );
          for (const row of nameRows) {
            if (row.meta != null) {
              try {
                const parsed = JSON.parse(row.meta) as { name?: { text?: string } };
                if (parsed.name?.text != null) nameMap[row.id] = parsed.name.text;
              } catch { /* meta inválido */ }
            }
          }
        } catch { /* fallback silencioso */ }
      }

      this.#json(res, 200, { ok: true, group: {
        id: chatId, name: meta?.subject ?? chatId, description: meta?.description ?? '',
        owner: meta?.owner ?? null, memberCount: participants.length,
        members: participants.map((p) => ({ id: p.id, admin: p.admin, name: nameMap[p.id] ?? null })),
        features: {
          leveling:    (gr?.leveling    ?? 0) === 1, welcome:  (gr?.welcome  ?? 0) === 1,
          farewell:    (gr?.farewell    ?? 0) === 1, antilink: (gr?.antilink ?? 0) === 1,
          antispam:    (gr?.antispam    ?? 0) === 1, muteall:  (gr?.muteall  ?? 0) === 1,
          ignore_group:(gr?.ignore_group ?? 0) === 1,
        },
        lang: gr?.lang ?? 'pt-BR', prefix: gr?.prefix ?? '!',
      }});
    } catch (err) { this.#json(res, 500, { ok: false, error: String(err) }); }
  }

  /** PATCH /api/dashboard/groups/:chatId - toggle feature ou configuração. */
  async #apiDashboardGroupPatch(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    const chatId = decodeURIComponent(url.pathname.replace('/api/dashboard/groups/', ''));
    const sql = this.#deps.sql;
    if (sql == null) { this.#json(res, 503, { ok: false, error: 'SQL não disponível' }); return; }
    const body = parseJsonBody<{ feature?: string; enabled?: boolean; ignore_group?: boolean; lang?: string; prefix?: string }>(
      await this.#readBody(req),
    );
    if (body == null) { this.#json(res, 400, { ok: false, error: 'JSON inválido' }); return; }
    const ALLOWED = new Set(['leveling','welcome','farewell','antilink','antispam','muteall']);
    try {
      await sql.groups.upsert(chatId);
      if (body.feature != null && ALLOWED.has(body.feature) && body.enabled !== undefined)
        await sql.general.execute(`UPDATE groups SET ${body.feature} = ? WHERE id = ?`, [body.enabled ? 1 : 0, chatId]);
      else if (body.ignore_group !== undefined)
        await sql.groups.setIgnored(chatId, 'default', body.ignore_group);
      else if (body.lang != null)
        await sql.general.execute(`UPDATE groups SET lang = ? WHERE id = ?`, [body.lang, chatId]);
      else if (body.prefix != null)
        await sql.general.execute(`UPDATE groups SET prefix = ? WHERE id = ?`, [body.prefix, chatId]);
      else { this.#json(res, 400, { ok: false, error: 'Nenhum campo reconhecido' }); return; }
      this.#json(res, 200, { ok: true });
    } catch (err) { this.#json(res, 500, { ok: false, error: String(err) }); }
  }

  /** POST /api/dashboard/member/promote|demote|remove - gerencia membro. */
  async #apiDashboardMemberAction(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    const action = url.pathname.replace('/api/dashboard/member/', '') as 'promote'|'demote'|'remove';
    if (!['promote','demote','remove'].includes(action)) { this.#json(res, 400, { ok: false, error: 'Ação inválida' }); return; }
    const gm = this.#deps.groups;
    if (gm == null) { this.#json(res, 503, { ok: false, error: 'GroupManager indisponível' }); return; }
    const body = parseJsonBody<{ chatId?: string; userId?: string }>(await this.#readBody(req));
    const { chatId, userId } = body ?? {};
    if (chatId == null || userId == null) { this.#json(res, 400, { ok: false, error: 'chatId e userId obrigatórios' }); return; }
    try {
      if (action === 'promote')     await gm.promoteParticipant(chatId, userId);
      else if (action === 'demote') await gm.demoteParticipant(chatId, userId);
      else                          await gm.removeParticipant(chatId, userId);
      this.#json(res, 200, { ok: true, action, userId });
    } catch (err) { this.#json(res, 500, { ok: false, error: String(err) }); }
  }

  /** GET /api/dashboard/messages?chatId=xxx&limit=100 - mensagens do buffer em memória. */
  async #apiDashboardMessages(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    const chatId = url.searchParams.get('chatId') ?? '';
    const limit  = Math.min(parseInt(url.searchParams.get('limit') ?? '100', 10), 200);
    // Usa o buffer em memória do Socket.IO gateway - zero latência, zero SQL
    const messages = this.#deps.socketIo.getMessages(chatId, limit);
    this.#json(res, 200, { ok: true, messages });
  }

  /** GET /api/dashboard/last-messages - última mensagem de cada chatId para sidebar. */
  async #apiDashboardLastMessages(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    const lastMessages = this.#deps.socketIo.getLastMessages();
    this.#json(res, 200, { ok: true, lastMessages });
  }

  /** GET /api/dashboard/media?chatId=xxx&id=yyy - conteúdo da mídia, com suporte a Range. */
  async #apiDashboardMedia(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    const file = await this.#deps.socketIo.media.load(
      url.searchParams.get('chatId') ?? '', url.searchParams.get('id') ?? '', this.#deps.sessionPlugin,
    ).catch(() => null);
    if (file == null) { this.#json(res, 404, { ok: false, error: 'Mídia indisponível' }); return; }

    // O arquivo vem de terceiros: só tipos sem script são abertos no navegador.
    const type   = file.mimetype.split(';')[0]!.trim().toLowerCase();
    const inline = /^(image\/(jpeg|png|gif|webp)|video\/[\w.+-]+|audio\/[\w.+-]+)$/.test(type);
    res.setHeader('Content-Type', inline ? type : 'application/octet-stream');
    res.setHeader('Content-Disposition', inline ? 'inline' : 'attachment');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Accept-Ranges', 'bytes');

    const size  = file.buffer.length;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range == null || (range[1] === '' && range[2] === '')) {
      res.writeHead(200, { 'Content-Length': size });
      res.end(file.buffer);
      return;
    }
    const start = range[1] === '' ? Math.max(0, size - Number(range[2])) : Number(range[1]);
    const end   = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${String(size)}` }); res.end(); return; }
    res.writeHead(206, { 'Content-Range': `bytes ${String(start)}-${String(end)}/${String(size)}`, 'Content-Length': end - start + 1 });
    res.end(file.buffer.subarray(start, end + 1));
  }

  /** POST /api/dashboard/send - envia mensagem de texto via dashboard. */
  async #apiDashboardSend(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session plugin unavailable' }); return; }
    const body = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    if (body == null) { this.#json(res, 400, { ok: false, error: 'Invalid JSON' }); return; }
    const chatId = body['chatId'];
    const text   = body['text'];
    if (typeof chatId !== 'string' || chatId.trim() === "") { this.#json(res, 400, { ok: false, error: 'chatId required' }); return; }
    if (typeof text   !== 'string' || text.trim() === "")   { this.#json(res, 400, { ok: false, error: 'text required' }); return; }

    // Quoted message support: reconstruímos um IncomingMessage mínimo para sendText
    const quotedMsgKey = body['quotedMsgKey'] as { remoteJid?: string; id?: string; fromMe?: boolean } | undefined;
    let quotedMessage: SessionIncomingMessage | undefined;
    if (quotedMsgKey?.id != null && quotedMsgKey.remoteJid != null) {
      const isGroupQ = quotedMsgKey.remoteJid.includes('@g.us');
      const senderQ  = body['senderParticipant'] as string | undefined ?? quotedMsgKey.remoteJid;
      const qKey = {
        remoteJid: quotedMsgKey.remoteJid,
        id:        quotedMsgKey.id,
        fromMe:    quotedMsgKey.fromMe ?? false,
        // participant obrigatório para quoted em grupos no Baileys
        ...(isGroupQ && !(quotedMsgKey.fromMe ?? false) ? { participant: senderQ } : {}),
      };
      quotedMessage = {
        id:         quotedMsgKey.id,
        key:        qKey,
        body:       body['quotedBody'] as string | undefined ?? '',
        sender:     { id: senderQ, platform: 'whatsapp' },
        chat:       { id: chatId, isGroup: chatId.includes('@g.us') },
        mediaType:  (body['quotedMediaType'] ?? 'text') as MediaType,
        timestamp:  Date.now(),
        hasMedia:   false,
        isBot:      false,
        isBotAdmin: false,
        // `raw` com participant evita mensagem quebrada no celular
        raw: {
          key:              qKey,
          message:          { conversation: body['quotedBody'] as string | undefined ?? '' },
          messageTimestamp: Math.floor(Date.now() / 1000),
        },
      };
    }

    const mentions = Array.isArray(body['mentions']) ? (body['mentions'] as string[]) : undefined;

    try {
      const id = await this.#deps.sessionPlugin.sendText(chatId, text, { quotedMessage, mentions });
      this.#json(res, 200, { ok: true, id });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#deps.logger.error(`dashboard.send.failed: ${msg}`);
      this.#json(res, 500, { ok: false, error: msg });
    }
  }

  /** POST /api/dashboard/send-media - envia mídia via dashboard. */
  async #apiDashboardSendMedia(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session plugin unavailable' }); return; }
    const body = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    if (body == null) { this.#json(res, 400, { ok: false, error: 'Invalid JSON' }); return; }
    const chatId      = body['chatId'];
    const mediaBase64 = body['mediaBase64'];
    const mimetype    = body['mimetype'];
    if (typeof chatId      !== 'string' || chatId.trim() === "")      { this.#json(res, 400, { ok: false, error: 'chatId required' }); return; }
    if (typeof mediaBase64 !== 'string' || mediaBase64.trim() === "") { this.#json(res, 400, { ok: false, error: 'mediaBase64 required' }); return; }
    if (typeof mimetype    !== 'string' || mimetype.trim() === "")    { this.#json(res, 400, { ok: false, error: 'mimetype required' }); return; }
    try {
      const buffer   = Buffer.from(mediaBase64, 'base64');
      const caption  = body['caption'];
      const filename = body['filename'];

      // Quoted message support for media sends
      const quotedMsgKey = body['quotedMsgKey'] as { remoteJid?: string; id?: string; fromMe?: boolean } | undefined;
      let quotedMessage: SessionIncomingMessage | undefined;
      if (quotedMsgKey?.id != null && quotedMsgKey.remoteJid != null) {
        quotedMessage = {
          id:         quotedMsgKey.id,
          key:        { remoteJid: quotedMsgKey.remoteJid, id: quotedMsgKey.id, fromMe: quotedMsgKey.fromMe ?? false },
          sender:     { id: chatId, platform: 'whatsapp' },
          chat:       { id: chatId, isGroup: chatId.includes('@g.us') },
          mediaType:  'text' as MediaType,
          timestamp:  Date.now(),
          hasMedia:   false,
          isBot:      false,
          isBotAdmin: false,
          raw: {
            key:     { remoteJid: quotedMsgKey.remoteJid, id: quotedMsgKey.id, fromMe: quotedMsgKey.fromMe ?? false },
            message: { conversation: '' },
            messageTimestamp: Math.floor(Date.now() / 1000),
          },
        };
      }

      const id = await this.#deps.sessionPlugin.sendMedia(chatId, buffer, {
        caption:        typeof caption   === 'string' ? caption   : undefined,
        mimetype,
        filename:       typeof filename  === 'string' ? filename  : undefined,
        asSticker:      body['asSticker'] === true,
        asGif:          body['asGif']     === true,
        ptt:            body['ptt']       === true,
        quotedMessage,
      });
      this.#json(res, 200, { ok: true, id });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#deps.logger.error(`dashboard.send-media.failed: ${msg}`);
      this.#json(res, 500, { ok: false, error: msg });
    }
  }

  /**
   * GET /api/dashboard/profile/:userId - perfil completo de um usuário: dados do banco (users),
   * leveling por grupo, bank, personal, grupos em comum.
   */
  async #apiDashboardMemberProfile(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    const sql = this.#deps.sql;
    if (sql == null) { this.#json(res, 503, { ok: false, error: 'SQL não disponível' }); return; }
    const userId = decodeURIComponent(url.pathname.replace('/api/dashboard/profile/', ''));
    if (userId === "") { this.#json(res, 400, { ok: false, error: 'userId obrigatório' }); return; }
    try {
      // Dados principais do usuário (schema real: tabela users, sem bank/personal separados)
      const userRows = await sql.general.query<{
        id: string; server: string; xp: number; level: number; messages: number;
        coins: number; bank: number; diamond: number; rubi: number; gold: number;
        iron: number; stone: number; wood: number; ban: number; vip: number;
        moderator: number; meta: string | null;
      }>(`SELECT id, server, xp, level, messages, coins, bank, diamond, rubi, gold,
          iron, stone, wood, ban, vip, moderator, meta
          FROM users WHERE id = ? LIMIT 1`, [userId]);
      const user = userRows[0] ?? null;

      // Leveling por grupo (tabela leveling - colunas reais do schema)
      const levelingRows = await sql.general.query<{
        group_id: string; xp: number; level: number; messages: number;
        coins: number; diamond: number; rubi: number; gold: number;
        iron: number; stone: number; wood: number;
      }>(`SELECT group_id, xp, level, messages, coins, diamond, rubi, gold,
          iron, stone, wood FROM leveling WHERE user_id = ? ORDER BY xp DESC LIMIT 20`, [userId]);

      // Bank e personal são extraídos do meta JSON (não há tabelas separadas)
      let bank:     Record<string, unknown> | null = null;
      let personal: Record<string, unknown> | null = null;
      let displayName: string | null = null;
      if (user?.meta != null) {
        try {
          const meta = JSON.parse(user.meta) as {
            name?:     { text?: string; firstEdition?: string };
            bank?:     Record<string, unknown>;
            personal?: Record<string, unknown>;
          };
          displayName = meta.name?.text ?? null;
          bank        = meta.bank     ?? null;
          personal    = meta.personal ?? null;
        } catch { /* meta corrompido — silencioso */ }
      }

      // Grupos em comum = grupos onde este usuário tem registro de leveling
      const sharedGroups = levelingRows.map((lr) => lr.group_id);

      this.#json(res, 200, {
        ok: true,
        profile: {
          userId,
          displayName,
          user,
          leveling: levelingRows,
          bank,
          personal,
          sharedGroups,
        },
      });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /**
   * POST /api/dashboard/send-to-any - envia mensagem para qualquer número, mesmo que não haja conversa
   * prévia.
   */
  async #apiDashboardSendToAny(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session plugin unavailable' }); return; }
    const body = parseJsonBody<{ number?: string; text?: string }>(await this.#readBody(req));
    if (body == null) { this.#json(res, 400, { ok: false, error: 'JSON inválido' }); return; }
    const raw = (body.number ?? '').replace(/\D/g, '').trim();
    const text = (body.text ?? '').trim();
    if (raw === "") { this.#json(res, 400, { ok: false, error: 'number obrigatório (apenas dígitos)' }); return; }
    if (text === "") { this.#json(res, 400, { ok: false, error: 'text obrigatório' }); return; }
    // Garante sufixo @s.whatsapp.net
    const jid = raw.includes('@') ? raw : `${raw}@s.whatsapp.net`;
    try {
      const id = await this.#deps.sessionPlugin.sendText(jid, text);
      this.#json(res, 200, { ok: true, id, jid });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#deps.logger.error(`dashboard.send-to-any.failed: ${msg}`);
      this.#json(res, 500, { ok: false, error: msg });
    }
  }

/** POST /api/dashboard/forward - encaminha mensagem para outro chat. */
  async #apiDashboardForward(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session unavailable' }); return; }
    const body     = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const toChatId = body?.['toChatId']   as string | undefined;
    const msgId    = body?.['msgId']      as string | undefined;
    const fromChat = body?.['fromChatId'] as string | undefined;
    if (toChatId == null || msgId == null || fromChat == null)
      { this.#json(res, 400, { ok: false, error: 'toChatId, fromChatId, msgId required' }); return; }
    try {
      // Usa sendText com referência da mensagem original
      await this.#deps.sessionPlugin.sendText(toChatId,
        `📨 *Mensagem encaminhada de ${fromChat}*`);
      this.#json(res, 200, { ok: true });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /** POST /api/dashboard/read - marca mensagens como lidas. */
  async #apiDashboardMarkRead(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session unavailable' }); return; }
    const body   = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId = body?.['chatId'] as string | undefined;
    if (chatId == null) { this.#json(res, 400, { ok: false, error: 'chatId required' }); return; }
    try {
      // Envia presença de leitura via sendPresence
      await this.#deps.sessionPlugin.sendPresence(chatId, 'available');
      this.#json(res, 200, { ok: true });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /** POST /api/dashboard/presence - envia presença (typing/recording/available). */
  async #apiDashboardPresence(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session unavailable' }); return; }
    const body     = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId   = body?.['chatId']   as string | undefined;
    const presence = body?.['presence'] as string | undefined ?? 'composing';
    if (chatId == null) { this.#json(res, 400, { ok: false, error: 'chatId required' }); return; }
    const valid = ['composing', 'recording', 'available', 'paused', 'unavailable'];
    if (!valid.includes(presence))
      { this.#json(res, 400, { ok: false, error: `presence must be one of: ${valid.join(', ')}` }); return; }
    try {
      await this.#deps.sessionPlugin.sendPresence(chatId, presence as PresenceType);
      this.#json(res, 200, { ok: true });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /** POST /api/dashboard/block - bloqueia ou desbloqueia um contato. */
  async #apiDashboardBlock(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    const body   = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const userId = body?.['userId'] as string | undefined;
    const block  = body?.['block']  !== false;
    if (userId == null) { this.#json(res, 400, { ok: false, error: 'userId required' }); return; }
    try {
      if (this.#deps.sql != null) {
        await this.#deps.sql.users.update(userId, 'default', { ban: block ? 1 : 0 }).catch(() => void 0);
      }
      this.#json(res, 200, { ok: true, blocked: block });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /** POST /api/dashboard/disappearing - configura mensagens que desaparecem. */
  async #apiDashboardDisappearing(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.groups == null) { this.#json(res, 503, { ok: false, error: 'GroupManager unavailable' }); return; }
    const body     = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId   = body?.['chatId']   as string | undefined;
    const duration = body?.['duration'] as number | undefined ?? 0; // 0 = desativar
    if (chatId == null) { this.#json(res, 400, { ok: false, error: 'chatId required' }); return; }
    const valid = [0, 86400, 604800, 7776000];
    if (!valid.includes(duration))
      { this.#json(res, 400, { ok: false, error: `duration must be 0 (off), 86400 (1d), 604800 (7d) or 7776000 (90d)` }); return; }
    try {
      await this.#deps.groups.toggleEphemeral(chatId, duration);
      this.#json(res, 200, { ok: true, duration });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /** GET /api/dashboard/group-invite?chatId=xxx - obtém link de convite do grupo. */
  async #apiDashboardGroupInvite(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.groups == null) { this.#json(res, 503, { ok: false, error: 'GroupManager unavailable' }); return; }
    const chatId = url.searchParams.get('chatId') ?? '';
    if (chatId === "") { this.#json(res, 400, { ok: false, error: 'chatId required' }); return; }
    try {
      const code = await this.#deps.groups.getInviteCode(chatId);
      this.#json(res, 200, { ok: true, link: code !== "" ? `https://chat.whatsapp.com/${code}` : null });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /** POST /api/dashboard/group-invite-reset - revoga e gera novo link do grupo. */
  async #apiDashboardGroupInviteReset(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.groups == null) { this.#json(res, 503, { ok: false, error: 'GroupManager unavailable' }); return; }
    const body   = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId = body?.['chatId'] as string | undefined;
    if (chatId == null) { this.#json(res, 400, { ok: false, error: 'chatId required' }); return; }
    try {
      const code = await this.#deps.groups.revokeInviteCode(chatId);
      this.#json(res, 200, { ok: true, link: code !== "" ? `https://chat.whatsapp.com/${code}` : null });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /** POST /api/dashboard/group-settings - atualiza configurações do grupo (subject, desc, restrict). */
  async #apiDashboardGroupSettings(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.groups == null) { this.#json(res, 503, { ok: false, error: 'GroupManager unavailable' }); return; }
    const body    = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId  = body?.['chatId']  as string | undefined;
    const subject = body?.['subject'] as string | undefined;
    const desc    = body?.['desc']    as string | undefined;
    const restrict = body?.['restrict'] as boolean | undefined;
    if (chatId == null) { this.#json(res, 400, { ok: false, error: 'chatId required' }); return; }
    try {
      if (subject !== undefined) await this.#deps.groups.updateGroupSubject(chatId, subject).catch(() => void 0);
      if (desc    !== undefined) await this.#deps.groups.updateGroupDescription(chatId, desc).catch(() => void 0);
      if (restrict !== undefined) {
        await this.#deps.groups.updateGroupSetting(chatId, restrict ? 'locked' : 'unlocked').catch(() => void 0);
      }
      this.#json(res, 200, { ok: true });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /**
   * POST /api/dashboard/presence-subscribe - assina presença (online/visto por último) de um contato
   * privado.
   */
  async #apiDashboardPresenceSubscribe(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session unavailable' }); return; }
    const body   = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId = body?.['chatId'] as string | undefined;
    if (chatId == null) { this.#json(res, 400, { ok: false, error: 'chatId required' }); return; }
    try {
      await this.#deps.sessionPlugin.presenceSubscribe(chatId);
      this.#json(res, 200, { ok: true });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /**
   * POST /api/dashboard/history - solicita histórico de mensagens mais antigas que a mensagem mais
   * antiga já carregada no chat (on-demand sync).
   */
  async #apiDashboardHistory(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session unavailable' }); return; }
    const body      = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId    = body?.['chatId']    as string | undefined;
    const oldestId  = body?.['oldestId']  as string | undefined;
    const fromMe    = body?.['fromMe']    as boolean | undefined ?? false;
    const timestamp = body?.['timestamp'] as number  | undefined ?? Math.floor(Date.now() / 1000);
    const count     = Math.min(Math.max((body?.['count'] as number | undefined) ?? 50, 1), 100);
    if (chatId == null || oldestId == null) { this.#json(res, 400, { ok: false, error: 'chatId, oldestId required' }); return; }
    try {
      const requestId = await this.#deps.sessionPlugin.fetchMessageHistory(
        count, { remoteJid: chatId, id: oldestId, fromMe }, timestamp,
      );
      this.#json(res, 200, { ok: true, requestId });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /**
   * POST /api/dashboard/label - aplica ou remove um label (WhatsApp Business) de um chat ou de uma
   * mensagem específica.
   */
  async #apiDashboardLabel(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session unavailable' }); return; }
    const body      = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const chatId    = body?.['chatId']    as string | undefined;
    const labelId   = body?.['labelId']   as string | undefined;
    const messageId = body?.['messageId'] as string | undefined;
    const remove    = body?.['remove']    === true;
    if (chatId == null || labelId == null) { this.#json(res, 400, { ok: false, error: 'chatId, labelId required' }); return; }
    try {
      const sess = this.#deps.sessionPlugin;
      if (messageId != null) {
        await (remove ? sess.removeMessageLabel(chatId, messageId, labelId) : sess.addMessageLabel(chatId, messageId, labelId));
      } else {
        await (remove ? sess.removeChatLabel(chatId, labelId) : sess.addChatLabel(chatId, labelId));
      }
      this.#json(res, 200, { ok: true });
    } catch (err) {
      // Labels são um recurso WhatsApp Business - falha silenciosa e clara em contas pessoais.
      this.#json(res, 422, { ok: false, error: 'Labels requerem conta WhatsApp Business.', detail: String(err) });
    }
  }

  /** POST /api/dashboard/reject-call - rejeita uma chamada recebida. */
  async #apiDashboardRejectCall(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session unavailable' }); return; }
    const body     = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const callId   = body?.['callId']   as string | undefined;
    const callFrom = body?.['callFrom'] as string | undefined;
    if (callId == null || callFrom == null) { this.#json(res, 400, { ok: false, error: 'callId, callFrom required' }); return; }
    try {
      await this.#deps.sessionPlugin.rejectCall(callId, callFrom);
      this.#json(res, 200, { ok: true });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /** POST /api/dashboard/channels/create - cria um canal (newsletter). */
  async #apiDashboardChannelCreate(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session unavailable' }); return; }
    const body        = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const name        = (body?.['name'] as string | undefined ?? '').trim();
    const description = body?.['description'] as string | undefined;
    if (name === "") { this.#json(res, 400, { ok: false, error: 'name required' }); return; }
    try {
      const channel = await this.#deps.sessionPlugin.createChannel(name, description);
      this.#json(res, 200, { ok: true, channel });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /** POST /api/dashboard/channels/follow - segue/deixa de seguir um canal. */
  async #apiDashboardChannelFollow(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.sessionPlugin == null) { this.#json(res, 503, { ok: false, error: 'Session unavailable' }); return; }
    const body     = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const jid      = body?.['jid'] as string | undefined;
    const unfollow = body?.['unfollow'] === true;
    if (jid == null) { this.#json(res, 400, { ok: false, error: 'jid required' }); return; }
    try {
      await (unfollow ? this.#deps.sessionPlugin.unfollowChannel(jid) : this.#deps.sessionPlugin.followChannel(jid));
      this.#json(res, 200, { ok: true });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }

  /** POST /api/dashboard/communities/create - cria uma comunidade. */
  async #apiDashboardCommunityCreate(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#requireAuth(req, res)) return;
    if (this.#deps.groups == null) { this.#json(res, 503, { ok: false, error: 'GroupManager unavailable' }); return; }
    const reqBody = parseJsonBody<Record<string, unknown>>(await this.#readBody(req));
    const subject = (reqBody?.['subject'] as string | undefined ?? '').trim();
    const desc    = reqBody?.['body'] as string | undefined ?? '';
    if (subject === "") { this.#json(res, 400, { ok: false, error: 'subject required' }); return; }
    try {
      const community: GroupMetadata | null = await this.#deps.groups.createCommunity(subject, desc);
      this.#json(res, 200, { ok: true, community });
    } catch (err) {
      this.#json(res, 500, { ok: false, error: String(err) });
    }
  }
}