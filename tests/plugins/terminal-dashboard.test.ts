// Sobe o servidor web do terminal com dependências simuladas e exercita o fluxo que o dashboard
// usa: login, páginas protegidas, assets e API de conversas.

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { TerminalHttpServer } from '../../src/plugins/terminal/transports/http-server.js';
import { AuthService } from '../../src/plugins/terminal/security/auth.service.js';
import { RateLimitService } from '../../src/plugins/terminal/security/rate-limit.service.js';
import { SessionGrantService } from '../../src/plugins/terminal/security/session-grant.service.js';
import { AuditService } from '../../src/plugins/terminal/observability/audit.service.js';
import { CommandExecutionService } from '../../src/plugins/terminal/execution/command-execution.service.js';
import { SocketIoGateway } from '../../src/plugins/terminal/transports/socket-io.gateway.js';
import { WebSocketGateway } from '../../src/plugins/terminal/transports/websocket.gateway.js';
import { FilesystemStaticProvider } from '../../src/plugins/terminal/infrastructure/static-files/filesystem-provider.js';
import { TERMINAL_DEFAULTS } from '../../src/plugins/terminal/config.js';

const PUBLIC_DIR = resolve(import.meta.dirname, '..', '..', 'src', 'plugins', 'terminal', 'public');
const silentLogger = {
  debug() {}, info() {}, warn() {}, error() {},
  child() { return silentLogger; },
};
const bus = { emit: async () => {}, on: () => () => {}, once: () => () => {}, off() {} };
const shell = { exec: async () => ({ code: 0, stdout: '', stderr: '' }), run: async () => ({ code: 0, stdout: '', stderr: '' }) };

describe('terminal web - dashboard', () => {
  let server: TerminalHttpServer;
  let base = '';
  let cookie = '';
  let gateway: SocketIoGateway;

  before(async () => {
    const cfg = { ...TERMINAL_DEFAULTS, host: '127.0.0.1', httpPort: 0, httpsPort: 0, operatorUser: 'admin', operatorPass: 'senha-forte', signingKey: 'chave-de-teste', disableIpBinding: true };
    const auth = new AuthService({ username: 'admin', password: 'senha-forte', grantTtlMs: 60_000, signingKey: 'chave-de-teste', disableIpBinding: true });
    const sessions = new SessionGrantService();
    const audit = new AuditService(bus as never, silentLogger as never);
    const exec = new CommandExecutionService(shell as never, bus as never, 5_000);
    const rows = [{ id: '1203@g.us', leveling: 1, welcome: 0, farewell: 0, antilink: 0, antispam: 0, muteall: 0, ignore_group: 0, lang: 'pt-BR', prefix: '!' }];
    server = new TerminalHttpServer({
      config: cfg, auth, sessions, audit, exec,
      rateLimit: new RateLimitService(60_000, 5, 60_000),
      socketIo: (gateway = new SocketIoGateway(sessions, auth, exec, audit)),
      ws: new WebSocketGateway(sessions, auth, audit, exec),
      sessionPlugin: null, staticFiles: new FilesystemStaticProvider(PUBLIC_DIR),
      logger: silentLogger as never, irisConfigPath: null,
      sql: { general: { query: async () => rows } } as never, groups: null,
    });
    const ports = await server.start();
    base = `http://127.0.0.1:${String(ports.httpPort)}`;
  });

  after(async () => { await server.stop(); });

  it('redireciona o dashboard para o login sem sessão', async () => {
    const res = await fetch(`${base}/dashboard`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.match(res.headers.get('location') ?? '', /\/login/);
  });

  it('rejeita senha errada e aceita a correta', async () => {
    const bad = await fetch(`${base}/login`, { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'x' }) });
    assert.equal(bad.status, 401);
    const ok = await fetch(`${base}/login`, { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'senha-forte' }) });
    assert.equal(ok.status, 200);
    cookie = (ok.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    assert.notEqual(cookie, '');
  });

  it('serve o dashboard e os assets com a sessão', async () => {
    const page = await fetch(`${base}/dashboard`, { headers: { cookie } });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Dashboard/);
    for (const asset of ['/assets/js/dashboard.js', '/assets/css/dashboard.css']) {
      const res = await fetch(`${base}${asset}`, { headers: { cookie } });
      assert.equal(res.status, 200, asset);
    }
  });

  it('a API de conversas exige sessão e devolve a lista', async () => {
    assert.equal((await fetch(`${base}/api/dashboard/groups`)).status, 401);
    const res = await fetch(`${base}/api/dashboard/groups`, { headers: { cookie } });
    const body = await res.json() as { ok: boolean; groups: { id: string }[] };
    assert.equal(body.ok, true);
    assert.equal(body.groups[0]?.id, '1203@g.us');
  });

  it('informa o IP do cliente para a página de bloqueio', async () => {
    const body = await (await fetch(`${base}/api/my-ip`)).json() as { ip: string };
    assert.match(body.ip, /127\.0\.0\.1|::1/);
  });

  it('as ações de sessão respondem 503 em vez de quebrar sem WhatsApp conectado', async () => {
    const res = await fetch(`${base}/api/dashboard/send`, { method: 'POST', headers: { cookie }, body: JSON.stringify({ chatId: 'x', text: 'oi' }) });
    assert.equal(res.status, 503);
  });

  it('serve a página clássica isolada da sessão do painel', async () => {
    const redirect = await fetch(`${base}/legacy`, { redirect: 'manual' });
    assert.equal(redirect.headers.get('location'), '/legacy/');
    for (const file of ['', 'homepage.css', 'homepage.min.js', 'sandbox.js', 'london.jpg', 'Cheats/CJ.png']) {
      assert.equal((await fetch(`${base}/legacy/${file}`)).status, 200, file);
    }
    const csp = (await fetch(`${base}/legacy/`)).headers.get('content-security-policy') ?? '';
    assert.match(csp, /^sandbox /);
    assert.doesNotMatch(csp, /allow-same-origin/);
  });

  const session = {
    downloadMedia: async (m: { id: string }) => ({ buffer: Buffer.from('0123456789'), mimetype: m.id === 'doc' ? 'text/html' : 'video/mp4' }),
  } as never;

  const media = (id: string, raw: object = {}) => ({ id, chat: { id: '55@s.whatsapp.net' }, hasMedia: true, raw: { message: raw } }) as never;
  const get = (id: string, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/dashboard/media?chatId=55%40s.whatsapp.net&id=${id}`, { headers: { cookie, ...headers } });

  it('entrega a mídia de uma conversa privada, com suporte a Range', async () => {
    gateway.media.remember(media('vid'));
    await gateway.media.load('55@s.whatsapp.net', 'vid', session);
    const full = await get('vid');
    assert.equal(full.headers.get('content-type'), 'video/mp4');
    assert.equal(await full.text(), '0123456789');
    const part = await get('vid', { range: 'bytes=2-4' });
    assert.equal(part.status, 206);
    assert.equal(await part.text(), '234');
    assert.equal((await get('vid', { cookie: '' })).status, 401);
  });

  it('nunca abre HTML dentro do painel', async () => {
    gateway.media.remember(media('doc'));
    await gateway.media.load('55@s.whatsapp.net', 'doc', session);
    const res = await get('doc');
    assert.equal(res.headers.get('content-type'), 'application/octet-stream');
    assert.equal(res.headers.get('content-disposition'), 'attachment');
  });

  it('não expõe mídia de visualização única', async () => {
    gateway.media.remember(media('once', { viewOnceMessageV2: { message: {} } }));
    assert.equal((await get('once')).status, 404);
  });
});
