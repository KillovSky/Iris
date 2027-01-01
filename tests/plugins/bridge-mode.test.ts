// Modo ponte de ponta a ponta: bootstrap real, API real e um adaptador de sessão no lugar do WhatsApp.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { bootstrap } from '../../src/bootstrap.js';
import { environmentOverrides } from '../../src/config/environment.js';
import type { Kernel } from '../../src/core/kernel.js';
import type { SessionPlugin } from '../../src/plugins/session/index.js';
import type { IncomingMessage, ISessionAdapter, SessionAdapterConnectOptions } from '../../src/plugins/session/contracts.js';

const PASSWORD = 'senha-do-teste';

describe('modo ponte', () => {
  const previousCwd = process.cwd();
  const localesDir  = resolve('locales');
  const sent: { chatId: string; text: string }[] = [];
  let read = 0;
  let connected: SessionAdapterConnectOptions;
  let kernel: Kernel;
  let root = '';
  let base = '';
  let session = '';
  let port = 0;

  const adapter = {
    botId: 'bot@s.whatsapp.net',
    botName: 'Íris',
    connect: (options: SessionAdapterConnectOptions) => {
      connected = options;
      options.onConnected('bot@s.whatsapp.net', 'Íris');
      return Promise.resolve();
    },
    disconnect: () => Promise.resolve(),
    markAsRead: () => { read++; return Promise.resolve(); },
    sendText: (chatId: string, text: string) => { sent.push({ chatId, text }); return Promise.resolve('id-enviado'); },
  } as unknown as ISessionAdapter;

  const post = (path: string, body: unknown, token = session): Promise<Response> => fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token !== '' ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

  before(async () => {
    root = mkdtempSync(join(tmpdir(), 'iris-bridge-'));
    mkdirSync(join(root, 'databases'));
    port = await new Promise<number>((done) => {
      const probe = createServer().listen(0, '127.0.0.1', () => {
        const free = (probe.address() as AddressInfo).port;
        probe.close(() => { done(free); });
      });
    });
    const configPath = join(root, 'databases', 'config.json');
    writeFileSync(configPath, JSON.stringify({
      secretKey: PASSWORD,
      useDisplay: false,
      plugins: {
        'iris/terminal': { httpPort: port, host: '127.0.0.1', tlsKeyPath: 'ausente.key', trustProxy: false },
        'iris/update-checker': { enabled: false },
      },
    }));
    process.chdir(root);
    kernel = await bootstrap({ configPath, localesDir, logLevel: 'error', bridge: true });
    const plugin = kernel.snapshot().get('iris/session')?.plugin as SessionPlugin;
    plugin.useAdapter(adapter);

    await kernel.start();
    base = `http://127.0.0.1:${String(port)}`;

    const login = await post('/login', { username: 'User', password: PASSWORD }, '');
    session = ((await login.json()) as { sessionId: string }).sessionId;
  });

  after(async () => {
    await kernel.stop();
    process.chdir(previousCwd);
    rmSync(root, { recursive: true, force: true });
  });

  it('não registra comandos nem automações', () => {
    const ids = [...kernel.snapshot().keys()];
    for (const id of ['iris/indexer', 'iris/groups', 'iris/antispam', 'iris/scheduler', 'iris/autopilot', 'iris/ai']) {
      assert.ok(!ids.includes(id), `${id} não deveria estar registrado`);
    }
  });

  it('não marca como lida nem responde a um comando recebido', async () => {
    connected.onMessage({
      id: 'm1', key: { remoteJid: 'a@s.whatsapp.net', id: 'm1', fromMe: false },
      sender: { id: 'a@s.whatsapp.net', platform: 'whatsapp' }, chat: { id: 'a@s.whatsapp.net', isGroup: false },
      body: '!ping', command: 'ping', args: [], mediaType: 'text', timestamp: Date.now(),
      hasMedia: false, isBot: false, isBotAdmin: false, raw: {},
    } as unknown as IncomingMessage);
    await new Promise((done) => setTimeout(done, 200));
    assert.equal(read, 0);
    assert.deepEqual(sent, []);
  });

  it('exibe no console as mensagens recebidas', async () => {
    const lines: string[] = [];
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array, ...rest: never[]) => {
      lines.push(String(chunk));
      return write(chunk, ...rest);
    }) as typeof process.stdout.write;
    try {
      connected.onMessage({
        id: 'm2', key: { remoteJid: 'a@s.whatsapp.net', id: 'm2', fromMe: false },
        sender: { id: 'a@s.whatsapp.net', platform: 'whatsapp' }, chat: { id: 'a@s.whatsapp.net', isGroup: false },
        body: 'texto visivel no console', mediaType: 'text', timestamp: Date.now(),
        hasMedia: false, isBot: false, isBotAdmin: false, raw: {},
      } as unknown as IncomingMessage);
      await new Promise((done) => setTimeout(done, 200));
    } finally { process.stdout.write = write; }
    assert.match(lines.join('\n'), /texto visivel no console/);
    assert.deepEqual(sent, []);
  });

  it('mantém a sessão do painel quando o navegador informa outro IP', async () => {
    const login = await post('/login', { username: 'User', password: PASSWORD, clientIp: '203.0.113.9' }, '');
    const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? '';
    const page = await fetch(`${base}/terminal`, { headers: { Cookie: cookie }, redirect: 'manual' });
    assert.equal(page.status, 200);
  });

  it('envia pela API', async () => {
    const response = await post('/api/dashboard/send', { chatId: 'a@s.whatsapp.net', text: 'oi' });
    assert.equal(response.status, 200);
    assert.deepEqual(sent, [{ chatId: 'a@s.whatsapp.net', text: 'oi' }]);
  });

  it('informa o estado do WhatsApp em /health', async () => {
    const health = await (await fetch(`${base}/health`)).json() as { whatsapp: string };
    assert.equal(health.whatsapp, 'connected');
  });

  it('recusa os modos de execução que ignoram a política do shell', async () => {
    for (const mode of ['node', 'repl', 'shell']) {
      const response = await post('/exec', { command: '1', mode });
      assert.equal(response.status, 400, mode);
    }
  });
});

describe('variáveis de ambiente', () => {
  it('só usa PORT no modo ponte e rejeita porta inválida', () => {
    assert.deepEqual(environmentOverrides({ PORT: '8080' }), {});
    assert.deepEqual(environmentOverrides({ PORT: '8080', IRIS_BRIDGE: '1' }), { bridgeMode: true, 'iris/terminal.httpPort': 8080 });
    assert.throws(() => environmentOverrides({ IRIS_HTTP_PORT: 'abc' }), /Porta HTTP inválida/);
  });
});
