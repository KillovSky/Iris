import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SafeBootPlugin } from '../../src/plugins/safe-boot/index.js';
import { isNewerVersion, UpdateCheckerPlugin } from '../../src/plugins/update-checker/index.js';
import { isSupervised, WatchdogPlugin } from '../../src/plugins/watchdog/index.js';
import type { PluginContext } from '../../src/contracts/plugin.js';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

function context(config: Record<string, unknown>, root: string, raw: Record<string, unknown> = {}) {
  const logs: { level: string; message: string }[] = [];
  const handlers = new Map<string, ((e: unknown) => void)[]>();
  const log = (level: string) => (message: string): void => { logs.push({ level, message }); };
  const ctx = {
    config, rootPath: root,
    rawConfig: { get: (path: string) => raw[path] },
    services: { register: () => undefined, get: () => { throw new Error('sem serviço'); } },
    logger: { debug: log('debug'), info: log('info'), warn: log('warn'), error: log('error') },
    eventBus: {
      emit: async () => undefined,
      on: (type: string, handler: (e: unknown) => void) => {
        handlers.set(type, [...(handlers.get(type) ?? []), handler]);
        return { unsubscribe: () => { handlers.set(type, (handlers.get(type) ?? []).filter((h) => h !== handler)); } };
      },
    },
  } as unknown as PluginContext;
  const fire = (type: string, event: unknown = {}): void => { for (const h of handlers.get(type) ?? []) h(event); };
  return { ctx, logs, fire, has: (type: string): boolean => (handlers.get(type) ?? []).length > 0 };
}

describe('update-checker', () => {
  let server: Server;
  let base = '';
  let remoteVersion = '9.9.9';
  let delayMs = 0;
  let root: string;

  before(async () => {
    root = mkdtempSync(join(tmpdir(), 'iris-update-'));
    writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '2.0.0' }));
    server = createServer((_req, res) => {
      setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ version: remoteVersion, homepage: 'https://exemplo.com/iris' })); }, delayMs);
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });
  after(() => { server.close(); rmSync(root, { recursive: true, force: true }); });

  it('compara versões numericamente: só uma versão MAIOR conta como atualização', () => {
    assert.equal(isNewerVersion('2.1.0', '2.0.0'), true);
    assert.equal(isNewerVersion('2.10.0', '2.9.0'), true, 'compara números, não texto');
    assert.equal(isNewerVersion('v3.0.0', '2.9.9'), true);
    assert.equal(isNewerVersion('2.0.0', '2.0.0'), false);
    assert.equal(isNewerVersion('1.9.0', '2.0.0'), false, 'build local mais novo que o do repositório');
    assert.equal(isNewerVersion('2.0.1-beta.1', '2.0.0'), true);
    assert.equal(isNewerVersion('abc', '2.0.0'), false);
    assert.equal(isNewerVersion('2.0', '2.0.0'), false);
  });

  it('checkNow encontra a atualização, e não avisa quando a local é mais nova', async () => {
    const plugin = new UpdateCheckerPlugin();
    const t = context({ repoUrl: base, enabled: false }, root);
    await plugin.init(t.ctx);
    remoteVersion = '2.1.0';
    assert.deepEqual(await plugin.checkNow().then((r) => [r.current, r.latest, r.hasUpdate, r.url]), ['2.0.0', '2.1.0', true, 'https://exemplo.com/iris']);
    remoteVersion = '1.0.0';
    assert.equal((await plugin.checkNow()).hasUpdate, false);
    assert.equal(plugin.getLastResult()?.latest, '1.0.0');
  });

  it('sem rede não derruba nada', async () => {
    const plugin = new UpdateCheckerPlugin();
    await plugin.init(context({ repoUrl: 'http://127.0.0.1:1', enabled: false }, root).ctx);
    const result = await plugin.checkNow();
    assert.deepEqual([result.latest, result.hasUpdate, result.current], [null, false, '2.0.0']);
  });

  it('a inicialização não espera a verificação de rede', async () => {
    remoteVersion = '3.0.0'; delayMs = 400;
    const plugin = new UpdateCheckerPlugin();
    const t = context({ repoUrl: base }, root);
    await plugin.init(t.ctx);
    const started = Date.now();
    await plugin.start(t.ctx);
    assert.ok(Date.now() - started < 200, `start() levou ${String(Date.now() - started)} ms`);
    await sleep(700);
    assert.ok(t.logs.some((l) => l.level === 'warn' && l.message === 'update-checker.new-version'));
    await plugin.stop(t.ctx);
    delayMs = 0;
  });

  it('desligado por config não faz requisição; aceita a chave antiga updateChecker.*', async () => {
    let hits = 0;
    const counter = createServer((_q, r) => { hits++; r.end('{}'); });
    await new Promise<void>((resolve) => { counter.listen(0, '127.0.0.1', resolve); });
    const url = `http://127.0.0.1:${String((counter.address() as AddressInfo).port)}`;
    const off = new UpdateCheckerPlugin();
    const a = context({ repoUrl: url, enabled: false }, root);
    await off.init(a.ctx); await off.start(a.ctx);
    const legacy = new UpdateCheckerPlugin();
    const b = context({}, root, { 'updateChecker.enabled': false, 'updateChecker.repoUrl': url });
    await legacy.init(b.ctx); await legacy.start(b.ctx);
    await sleep(100);
    assert.equal(hits, 0);
    counter.close();
  });
});

describe('safe-boot', () => {
  it('detecta encerramento abrupto no boot seguinte', async () => {
    const root = mkdtempSync(join(tmpdir(), 'iris-boot-'));
    mkdirSync(join(root, 'databases'));
    const state = join(root, 'databases', '.boot-state.json');
    try {
      const first = new SafeBootPlugin();
      const a = context({}, root);
      await first.init(a.ctx); await first.start(a.ctx);
      assert.equal(first.wasCleanShutdown(), true, 'primeiro boot');
      assert.equal(JSON.parse(readFileSync(state, 'utf-8')).running, true);

      // processo morreu sem parar o plugin: o arquivo continua com running = true
      const crashed = new SafeBootPlugin();
      const b = context({}, root);
      await crashed.init(b.ctx); await crashed.start(b.ctx);
      assert.equal(crashed.wasCleanShutdown(), false);
      assert.ok(b.logs.some((l) => l.level === 'warn' && l.message === 'safe-boot.unclean-shutdown'));

      await crashed.stop(b.ctx);                        // desligamento correto
      assert.equal(JSON.parse(readFileSync(state, 'utf-8')).running, false);
      const next = new SafeBootPlugin();
      const c = context({}, root);
      await next.init(c.ctx); await next.start(c.ctx);
      assert.equal(next.wasCleanShutdown(), true);
      assert.ok(next.lastBootAt() > 0);
      await next.stop(c.ctx);

      writeFileSync(state, '{ isso não é json');         // arquivo corrompido não pode quebrar o boot
      const corrupt = new SafeBootPlugin();
      const d = context({}, root);
      await corrupt.init(d.ctx); await corrupt.start(d.ctx);
      assert.equal(corrupt.wasCleanShutdown(), true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe('watchdog', () => {
  const quick = { heartbeatMs: 10, autoRestartMs: 40, idleAlertMinutes: 0.0005 };   // idle = 30 ms

  it('reconhece supervisores (PM2, systemd, Docker, Kubernetes e IRIS_SUPERVISED)', () => {
    const none = (): boolean => false;
    assert.equal(isSupervised({}, none), false);
    for (const env of [{ IRIS_SUPERVISED: '1' }, { PM2_HOME: '/x' }, { pm_id: '0' }, { INVOCATION_ID: 'abc' }, { KUBERNETES_SERVICE_HOST: '10.0.0.1' }, { container: 'podman' }]) {
      assert.equal(isSupervised(env, none), true, JSON.stringify(env));
    }
    assert.equal(isSupervised({}, () => true), true, '/.dockerenv');
    assert.equal(isSupervised({ IRIS_SUPERVISED: '0' }, none), false);
  });

  it('reinicia o processo após o tempo sem reconexão quando há supervisor', async () => {
    const exits: number[] = [];
    const plugin = new WatchdogPlugin({ exit: (c) => { exits.push(c); }, supervised: () => true });
    const t = context(quick, process.cwd());
    await plugin.start(t.ctx);
    t.fire('session:disconnected', { reason: 'x', willReconnect: true });
    await sleep(120);
    assert.deepEqual(exits, [1]);
    await plugin.stop(t.ctx);
  });

  it('reconectar a tempo cancela o reinício', async () => {
    const exits: number[] = [];
    const plugin = new WatchdogPlugin({ exit: (c) => { exits.push(c); }, supervised: () => true });
    const t = context(quick, process.cwd());
    await plugin.start(t.ctx);
    t.fire('session:disconnected', { reason: 'x', willReconnect: true });
    await sleep(10);
    t.fire('session:connected');
    await sleep(100);
    assert.deepEqual(exits, []);
    await plugin.stop(t.ctx);
  });

  it('sem supervisor não derruba o processo, só registra o motivo (a menos que autoRestart seja true)', async () => {
    const exits: number[] = [];
    const plain = new WatchdogPlugin({ exit: (c) => { exits.push(c); }, supervised: () => false });
    const a = context(quick, process.cwd());
    await plain.start(a.ctx);
    a.fire('session:disconnected', { reason: 'x', willReconnect: false });
    await sleep(120);
    assert.deepEqual(exits, []);
    assert.ok(a.logs.some((l) => l.level === 'error' && /não é supervisionado/.test(l.message)));
    await plain.stop(a.ctx);

    const forced = new WatchdogPlugin({ exit: (c) => { exits.push(c); }, supervised: () => false });
    const b = context({ ...quick, autoRestart: true }, process.cwd());
    await forced.start(b.ctx);
    b.fire('session:disconnected', { reason: 'x', willReconnect: false });
    await sleep(120);
    assert.deepEqual(exits, [1]);
    await forced.stop(b.ctx);

    const never = new WatchdogPlugin({ exit: (c) => { exits.push(c); }, supervised: () => true });
    const c = context({ ...quick, autoRestart: false }, process.cwd());
    await never.start(c.ctx);
    c.fire('session:disconnected', { reason: 'x', willReconnect: false });
    await sleep(120);
    assert.deepEqual(exits, [1], 'autoRestart: false nunca reinicia');
    await never.stop(c.ctx);
  });

  it('o alerta de ociosidade conta a partir da última MENSAGEM recebida', async () => {
    const idle = async (withMessages: boolean): Promise<boolean> => {
      const plugin = new WatchdogPlugin({ exit: () => undefined, supervised: () => false });
      const t = context({ ...quick, autoRestartMs: 60_000 }, process.cwd());
      await plugin.start(t.ctx);
      t.fire('session:connected');
      for (let i = 0; i < 8; i++) {
        await sleep(12);
        if (withMessages) t.fire('message:received', {});
      }
      await plugin.stop(t.ctx);
      return t.logs.some((l) => /sem mensagens por muito tempo/.test(l.message));
    };
    assert.equal(await idle(true), false, 'com mensagens chegando não há alerta');
    assert.equal(await idle(false), true, 'sem mensagens há alerta');
  });

  it('aceita a configuração direto no bloco do plugin e a chave antiga watchdog', async () => {
    const off = new WatchdogPlugin();
    const a = context({ enabled: false }, process.cwd());
    await off.start(a.ctx);
    assert.equal(a.has('session:connected'), false);
    const legacy = new WatchdogPlugin();
    const b = context({ watchdog: { enabled: false } }, process.cwd());
    await legacy.start(b.ctx);
    assert.equal(b.has('session:connected'), false);
    const on = new WatchdogPlugin();
    const c = context({}, process.cwd());
    await on.start(c.ctx);
    assert.equal(c.has('message:received'), true);
    await on.stop(c.ctx);
  });
});
