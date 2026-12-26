import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { EventBus } from '../../src/core/event-bus.js';
import { Kernel } from '../../src/core/kernel.js';
import { JsonConfigProvider } from '../../src/infrastructure/config/json.adapter.js';
import { ConsoleLoggerProvider } from '../../src/infrastructure/logger/console.adapter.js';
import { AiPlugin, type IAi } from '../../src/plugins/ai/index.js';
import { BasePlugin } from '../../src/plugins/base-plugin.js';
import { SafeBootPlugin } from '../../src/plugins/safe-boot/index.js';
import { UpdateCheckerPlugin } from '../../src/plugins/update-checker/index.js';
import { WatchdogPlugin } from '../../src/plugins/watchdog/index.js';
import { merge, pluginSettings, unflatten } from '../../src/utils/plugin-config.js';
import type { PluginContext } from '../../src/contracts/plugin.js';

const EXAMPLE = JSON.parse(readFileSync('databases/config.example.json', 'utf-8')) as Record<string, unknown> & { plugins: Record<string, Record<string, unknown>> };

describe('Kernel.provideService', () => {
  it('serviços que não são plugins ficam acessíveis pelo ID, e IDs repetidos são recusados', async () => {
    const logger = new ConsoleLoggerProvider({ minLevel: 'error' });
    const config = await new JsonConfigProvider({ filePath: 'databases/config.example.json' }).load();
    const kernel = new Kernel({ loggerProvider: logger, eventBus: new EventBus(logger.forScope('bus')), config, i18n: {} as never, rootPath: process.cwd(), rawConfig: config });
    const service = { get: (key: string) => (key === 'botName' ? 'Teste' : undefined) };
    kernel.provideService('iris/config', service);
    assert.throws(() => kernel.provideService('iris/config', service), /já registrado/);
    let found: unknown = 'não chamado';
    kernel.register(new (class extends BasePlugin {
      readonly meta = { id: 'test/consumer', version: '1', description: 'consumidor', dependencies: [] as string[] } as const;
      protected override async onStart(ctx: PluginContext): Promise<void> { found = ctx.services.getOrNull<typeof service>('iris/config')?.get('botName'); }
    })());
    assert.throws(() => kernel.provideService('test/consumer', service), /já registrado/, 'não pode esconder um plugin');
    await kernel.start();
    assert.equal(found, 'Teste');
    await kernel.stop();
  });
});

describe('plugin-config', () => {
  it('reconstrói objetos aninhados a partir de chaves com ponto', () => {
    assert.deepEqual(unflatten({ 'a.b.c': 1, 'a.b.d': [1, 2], e: 'x', 'a.f': true }), { a: { b: { c: 1, d: [1, 2] }, f: true }, e: 'x' });
    assert.deepEqual(unflatten({ text: { enabled: true }, 'text.order': ['a'] }), { text: { enabled: true, order: ['a'] } });
  });

  it('mescla em profundidade, e o segundo vence; arrays são substituídos', () => {
    assert.deepEqual(merge({ a: { x: 1, y: 2 }, l: [1] }, { a: { y: 3 }, l: [9] }), { a: { x: 1, y: 3 }, l: [9] });
  });

  it('lê o bloco plugins.<id> do config bruto, e ctx.config (aninhado ou plano) por cima', () => {
    const rawConfig = { get: () => undefined, toObject: () => ({ 'plugins.iris/x.text.enabled': true, 'plugins.iris/x.cooldown': 5, 'plugins.iris/y.cooldown': 99, botName: 'Íris' }) };
    const ctx = { rawConfig, config: { 'text.order': ['a'], cooldown: 7 } } as unknown as PluginContext;
    assert.deepEqual(pluginSettings(ctx, 'iris/x'), { text: { enabled: true, order: ['a'] }, cooldown: 7 });
    assert.deepEqual(pluginSettings({ rawConfig: { get: () => undefined }, config: { a: { b: 1 } } } as unknown as PluginContext, 'iris/x'), { a: { b: 1 } }, 'sem toObject');
  });
});

describe('Kernel real com os plugins de IA, watchdog, update-checker e safe-boot', () => {
  let server: Server;
  let base = '';
  let root: string;
  let png: Buffer;

  before(async () => {
    png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#445566' } }).png().toBuffer();
    root = mkdtempSync(join(tmpdir(), 'iris-kernel-'));
    mkdirSync(join(root, 'databases'));
    server = createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        if (req.url === '/v1/chat/completions') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'resposta do modelo local' } }] })); return; }
        if (req.url === '/sdapi/v1/txt2img') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ images: [png.toString('base64')] })); return; }
        res.writeHead(404); res.end();
      });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });
  after(() => { server.close(); rmSync(root, { recursive: true, force: true }); });

  async function boot(edit: (cfg: typeof EXAMPLE) => void) {
    const cfg = structuredClone(EXAMPLE);
    edit(cfg);
    const file = join(root, `config-${String(Math.random()).slice(2)}.json`);
    writeFileSync(file, JSON.stringify(cfg));
    const config = await new JsonConfigProvider({ filePath: file }).load();
    const logger = new ConsoleLoggerProvider({ minLevel: 'error' });
    const captured: { ai?: IAi; unclean?: boolean } = {};
    const probe = new (class extends BasePlugin {
      readonly meta = { id: 'test/probe', version: '1', description: 'sonda', dependencies: ['iris/ai', 'iris/safe-boot'] as string[] } as const;
      protected override async onStart(ctx: PluginContext): Promise<void> {
        captured.ai = ctx.services.get<IAi>('iris/ai');
        captured.unclean = !ctx.services.get<SafeBootPlugin>('iris/safe-boot').wasCleanShutdown();
      }
    })();
    const kernel = new Kernel({ loggerProvider: logger, eventBus: new EventBus(logger.forScope('bus')), config, i18n: {} as never, rootPath: root, rawConfig: config });
    kernel.register(new AiPlugin()).register(new SafeBootPlugin()).register(new UpdateCheckerPlugin()).register(new WatchdogPlugin()).register(probe);
    await kernel.start();
    return { kernel, captured };
  }

  it('com o config de exemplo, sem chaves, nada de IA fica ativo e tudo inicia e para sem erro', async () => {
    const { kernel, captured } = await boot((cfg) => {
      cfg.plugins['iris/update-checker'] = { enabled: false };       // não fazer rede no teste
    });
    const status = captured.ai?.status();
    assert.deepEqual([status?.textEnabled, status?.text, status?.image], [false, [], []]);
    await kernel.stop();
  });

  it('o bloco plugins["iris/ai"] do config chega ao plugin e a conversa e a imagem funcionam', async () => {
    const { kernel, captured } = await boot((cfg) => {
      cfg['allowGPT'] = true;
      cfg.plugins['iris/update-checker'] = { enabled: false };
      cfg.plugins['iris/watchdog'] = { enabled: false };
      cfg.plugins['iris/ai'] = {
        userCooldownMs: 0,
        text:  { providers: { ollama: { baseUrl: `${base}/v1`, model: 'm' } } },
        image: { providers: { a1111: { baseUrl: base } } },
      };
    });
    const ai = captured.ai as IAi;
    assert.deepEqual(ai.status().text.map((p) => p.id), ['ollama']);
    assert.deepEqual(ai.status().image.map((p) => p.id), ['a1111']);
    assert.deepEqual(await ai.ask('u', 'oi'), { ok: true, text: 'resposta do modelo local', provider: 'ollama' });
    const image = await ai.imagine('u', 'um gato');
    assert.equal(image.ok && image.local, true);
    await kernel.stop();
  });

  it('o safe-boot guarda o estado e o seguinte detecta o desligamento correto', async () => {
    const state = join(root, 'databases', '.boot-state.json');
    const first = await boot((cfg) => { cfg.plugins['iris/update-checker'] = { enabled: false }; cfg.plugins['iris/watchdog'] = { enabled: false }; });
    assert.equal(JSON.parse(readFileSync(state, 'utf-8')).running, true);
    await first.kernel.stop();
    assert.equal(JSON.parse(readFileSync(state, 'utf-8')).running, false);
    const second = await boot((cfg) => { cfg.plugins['iris/update-checker'] = { enabled: false }; cfg.plugins['iris/watchdog'] = { enabled: false }; });
    assert.equal(second.captured.unclean, false);
    await second.kernel.stop();
  });
});
