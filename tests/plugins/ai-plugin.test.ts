import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { AiPlugin } from '../../src/plugins/ai/index.js';
import type { PluginContext } from '../../src/contracts/plugin.js';

const EXAMPLE = JSON.parse(readFileSync('databases/config.example.json', 'utf-8')) as { plugins: Record<string, Record<string, unknown>> };

function context(config: Record<string, unknown>, root: Record<string, unknown> = {}): PluginContext {
  const logs: string[] = [];
  const logger = { debug() {}, info: (m: string) => logs.push(m), warn: (m: string) => logs.push(`WARN ${m}`), error() {} };
  return {
    logger, config, rootPath: process.cwd(), logs,
    rawConfig: { get: (path: string) => root[path] },
  } as unknown as PluginContext;
}

describe('plugin iris/ai', () => {
  let server: Server;
  let base = '';
  let png: Buffer;
  const envBackup = { ...process.env };

  before(async () => {
    png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#112233' } }).png().toBuffer();
    server = createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        if (req.url === '/v1/chat/completions') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'oi do servidor local' } }] })); return; }
        if (req.url === '/sdapi/v1/txt2img') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ images: [png.toString('base64')] })); return; }
        res.writeHead(404); res.end();
      });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  after(() => {
    server.close();
    for (const key of Object.keys(process.env)) if (!(key in envBackup)) delete process.env[key];
  });

  const start = async (config: Record<string, unknown>, root: Record<string, unknown> = {}): Promise<AiPlugin> => {
    const plugin = new AiPlugin();
    await plugin.init(context(config, root));
    return plugin;
  };

  it('com o bloco do exemplo e sem chaves nada fica ativo', async () => {
    for (const key of ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'TOGETHER_API_KEY', 'STABILITY_API_KEY', 'REPLICATE_API_TOKEN', 'HF_TOKEN', 'HUGGINGFACE_API_KEY', 'IRIS_AI_API_KEY']) delete process.env[key];
    const plugin = await start(EXAMPLE.plugins['iris/ai'] ?? {}, { allowGPT: false });
    const status = plugin.status();
    assert.deepEqual([status.textEnabled, status.text, status.image], [false, [], []]);
    assert.equal((await plugin.ask('u', 'oi') as { reason: string }).reason, 'disabled');
    assert.equal((await plugin.imagine('u', 'gato') as { reason: string }).reason, 'no_provider');
  });

  it('allowGPT liga o texto e a chave vem do ambiente', async () => {
    process.env['GROQ_API_KEY'] = 'chave-de-teste';
    const plugin = await start({}, { allowGPT: true });
    assert.deepEqual(plugin.status().text.map((p) => p.id), ['groq']);
    assert.equal(plugin.status().textEnabled, true);
    assert.equal((await start({ text: { enabled: false } }, { allowGPT: true })).status().textEnabled, false);
    delete process.env['GROQ_API_KEY'];
  });

  it('um servidor local de texto e outro de imagem funcionam de ponta a ponta', async () => {
    const plugin = await start({
      text:  { providers: { ollama: { baseUrl: `${base}/v1`, model: 'm' } } },
      image: { providers: { a1111: { baseUrl: base } } },
    }, { allowGPT: true, botName: 'Teste' });
    assert.deepEqual(await plugin.ask('u', 'oi'), { ok: true, text: 'oi do servidor local', provider: 'ollama' });
    const image = await plugin.imagine('u', 'um gato', { width: 300, height: 300 });
    assert.deepEqual([image.ok, image.ok && image.provider, image.ok && image.local], [true, 'a1111', true]);
    assert.deepEqual(await plugin.complete('oi', { userId: 'x' }), { text: 'oi do servidor local' });
  });

  it('o mediaSettings legado define a ordem e o tamanho; API desconhecida gera aviso', async () => {
    const warnings: string[] = [];
    const plugin = new AiPlugin();
    const ctx = context({ image: { providers: { a1111: { baseUrl: base }, pollinations: { baseUrl: base } } } }, {
      mediaSettings: { API: 'pollinations', width: 640, height: 384, steps: 12, negativePrompt: 'feio' },
    });
    (ctx.logger as unknown as { warn: (m: string) => void }).warn = (m) => warnings.push(m);
    await plugin.init(ctx);
    assert.deepEqual(plugin.status().image.map((p) => p.id), ['pollinations', 'a1111']);

    const diffusers = new AiPlugin();
    const ctx2 = context({}, { mediaSettings: { API: 'diffusers' } });
    (ctx2.logger as unknown as { warn: (m: string) => void }).warn = (m) => warnings.push(m);
    await diffusers.init(ctx2);
    assert.ok(warnings.some((w) => /diffusers.*não é suportado/.test(w)));
  });

  it('antes de init() o serviço não existe e o uso falha com mensagem clara', async () => {
    const plugin = new AiPlugin();
    assert.equal(plugin.service, null);
    assert.throws(() => plugin.status(), /antes de init/);
  });
});
