import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { buildImageProviders, fillComfyWorkflow } from '../../src/plugins/ai/image-providers.js';
import { buildTextProviders, stripThinking } from '../../src/plugins/ai/text-providers.js';
import { looksLikeImage } from '../../src/plugins/ai/service.js';
import type { ImageRequest } from '../../src/plugins/ai/types.js';

interface Seen { method: string; url: string; headers: IncomingMessage['headers']; body: string }

const IMAGE_REQUEST: ImageRequest = { prompt: 'um gato', negative: 'feio', width: 512, height: 768, steps: 20, guidance: 4, seed: 7 };

describe('provedores de IA', () => {
  let server: Server;
  let base = '';
  let png: Buffer;
  let root: string;
  let polls = 0;
  const seen: Seen[] = [];

  const send = (res: ServerResponse, status: number, body: unknown, type = 'application/json'): void => {
    res.writeHead(status, { 'content-type': type });
    res.end(Buffer.isBuffer(body) ? body : typeof body === 'string' ? body : JSON.stringify(body));
  };
  const lastSeen = (): Seen => seen[seen.length - 1] as Seen;

  before(async () => {
    png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } }).png().toBuffer();
    root = mkdtempSync(join(tmpdir(), 'iris-ai-'));
    mkdirSync(join(root, 'wf'));
    writeFileSync(join(root, 'wf', 'basic.json'), JSON.stringify({
      '3': { class_type: 'KSampler', inputs: { seed: 0, steps: 1, cfg: 1, positive: ['6', 0], negative: ['7', 0] } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: 'x' } },
      '7': { class_type: 'CLIPTextEncode', inputs: { text: 'y' } },
      '5': { class_type: 'EmptyLatentImage', inputs: { width: 1, height: 1 } },
      '9': { class_type: 'SaveImage', inputs: {} },
    }));

    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf-8');
        seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
        const url = req.url ?? '';

        if (url === '/oai/v1/chat/completions') {
          if (req.headers.authorization !== 'Bearer sk-test') return send(res, 401, { error: 'sk-test-secret-value-1234567890 invalid' });
          return send(res, 200, { choices: [{ message: { content: '<think>pensando</think>Olá do OpenAI' } }] });
        }
        if (url === '/down/v1/chat/completions') return send(res, 500, 'boom');
        if (url === '/anthropic/v1/messages') return send(res, 200, { content: [{ type: 'text', text: 'Olá da Anthropic' }] });
        if (url.startsWith('/gemini/v1beta/models/')) return send(res, 200, { candidates: [{ content: { parts: [{ text: 'Olá do Gemini' }] } }] });

        if (url.startsWith('/poll/prompt/')) return send(res, 200, png, 'image/png');
        if (url === '/oai/v1/images/generations') return send(res, 200, { data: [{ b64_json: png.toString('base64') }] });
        if (url.startsWith('/stab/v2beta/stable-image/generate/')) return send(res, 200, png, 'image/png');
        if (url.startsWith('/hf/models/')) return send(res, 200, png, 'image/png');
        if (url === '/sd/sdapi/v1/txt2img') return send(res, 200, { images: [png.toString('base64')] });
        if (url === '/rep/v1/models/owner/model/predictions') {
          return send(res, 201, { status: 'processing', urls: { get: `${base}/rep/get/1` } });
        }
        if (url === '/rep/get/1') {
          polls++;
          return send(res, 200, polls < 2 ? { status: 'processing', urls: { get: `${base}/rep/get/1` } } : { status: 'succeeded', output: [`${base}/rep/file.png`] });
        }
        if (url === '/rep/file.png') return send(res, 200, png, 'image/png');

        if (url === '/comfy/prompt') return send(res, 200, { prompt_id: 'abc' });
        if (url === '/comfy/history/abc') return send(res, 200, { abc: { outputs: { '9': { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] } } } });
        if (url.startsWith('/comfy/view?')) return send(res, 200, png, 'image/png');
        return send(res, 404, 'nada');
      });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });

  const text = (settings: Record<string, object>, order?: string[]) => buildTextProviders(settings, order, {});
  const request = { messages: [{ role: 'system' as const, content: 'sys' }, { role: 'user' as const, content: 'oi' }], temperature: 0.5, maxTokens: 50 };

  it('só monta provedores configurados e lê a chave do ambiente', () => {
    assert.equal(text({}).length, 0);
    assert.deepEqual(text({ openai: { apiKey: 'k' } }).map((p) => p.id), ['openai']);
    assert.deepEqual(buildTextProviders({}, undefined, { GROQ_API_KEY: 'g', OPENAI_API_KEY: 'o' }).map((p) => p.id), ['openai', 'groq']);
    assert.deepEqual(text({ ollama: {} }).map((p) => p.id), ['ollama']);
    assert.deepEqual(text({ openai: { apiKey: 'k', enabled: false } }).map((p) => p.id), []);
    assert.deepEqual(text({ custom: { baseUrl: base } }).map((p) => p.id), [], 'custom sem model é ignorado');
  });

  it('openai: envia a chave, remove o raciocínio e não vaza a chave nos erros', async () => {
    const [ok] = text({ openai: { apiKey: 'sk-test', baseUrl: `${base}/oai/v1`, model: 'm' } });
    assert.equal(await ok?.chat(request), 'Olá do OpenAI');
    assert.deepEqual(JSON.parse(lastSeen().body).messages[0], { role: 'system', content: 'sys' });

    const [bad] = text({ openai: { apiKey: 'errada', baseUrl: `${base}/oai/v1`, model: 'm' } });
    await assert.rejects(() => bad?.chat(request) ?? Promise.reject(new Error('sem provedor')), (err: Error) => {
      assert.match(err.message, /HTTP 401/);
      assert.equal(err.message.includes('sk-test-secret'), false);
      return true;
    });
    assert.equal(stripThinking('<think>a\nb</think>resposta'), 'resposta');
  });

  it('openai: imagens vão como data URL e só provedores com visão as aceitam', async () => {
    const providers = text({ openai: { apiKey: 'sk-test', baseUrl: `${base}/oai/v1`, model: 'm' }, groq: { apiKey: 'x' } });
    assert.deepEqual(providers.map((p) => [p.id, p.vision]), [['openai', true], ['groq', false]]);
    await providers[0]?.chat({ ...request, messages: [{ role: 'user', content: 'o que é?', images: [png] }] });
    const content = JSON.parse(lastSeen().body).messages[0].content as { type: string; image_url?: { url: string } }[];
    assert.equal(content[1]?.type, 'image_url');
    assert.match(content[1]?.image_url?.url ?? '', /^data:image\/jpeg;base64,/);
  });

  it('anthropic e gemini usam os formatos próprios, com a chave em cabeçalho', async () => {
    const [anthropic] = text({ anthropic: { apiKey: 'a-key', baseUrl: `${base}/anthropic` } });
    assert.equal(await anthropic?.chat({ ...request, messages: [{ role: 'system', content: 's' }, { role: 'assistant', content: 'inicio' }, { role: 'user', content: 'oi' }, { role: 'user', content: 'tudo bem?' }] }), 'Olá da Anthropic');
    const sent = JSON.parse(lastSeen().body) as { system: string; messages: { role: string; content: string }[] };
    assert.equal(lastSeen().headers['x-api-key'], 'a-key');
    assert.equal(sent.system, 's');
    assert.deepEqual(sent.messages, [{ role: 'user', content: 'oi\n\ntudo bem?' }], 'começa pelo usuário e junta turnos seguidos');

    const [gemini] = text({ gemini: { apiKey: 'g-key', baseUrl: `${base}/gemini` } });
    assert.equal(await gemini?.chat(request), 'Olá do Gemini');
    assert.equal(lastSeen().headers['x-goog-api-key'], 'g-key');
    assert.equal(lastSeen().url.includes('g-key'), false);
  });

  it('erro HTTP vira falha com indicação de nova tentativa', async () => {
    const [down] = text({ openai: { apiKey: 'k', baseUrl: `${base}/down/v1`, model: 'm' } });
    await assert.rejects(() => down?.chat(request) ?? Promise.reject(new Error('x')), (err: Error & { retryable?: boolean }) => err.retryable === true);
  });

  const images = (settings: Record<string, object>, order?: string[]) => buildImageProviders({
    settings, ...(order != null ? { order } : {}), env: {}, rootPath: root, timeoutMs: 5_000, pollTimeoutMs: 5_000,
  });

  it('imagem: só monta o que está configurado (locais e Pollinations exigem bloco)', () => {
    assert.equal(images({}).length, 0);
    assert.deepEqual(images({ a1111: {}, pollinations: {}, comfyui: { workflowFile: 'x' } }).map((p) => [p.id, p.local]), [['a1111', true], ['comfyui', true], ['pollinations', false]]);
    assert.deepEqual(buildImageProviders({ settings: {}, env: { OPENAI_API_KEY: 'k' }, rootPath: root, timeoutMs: 1, pollTimeoutMs: 1 }).map((p) => p.id), ['openai']);
  });

  it('imagem: cada provedor devolve uma imagem válida', async () => {
    const all = images({
      pollinations: { baseUrl: `${base}/poll` },
      openai: { apiKey: 'k', baseUrl: `${base}/oai/v1` },
      stability: { apiKey: 'k', baseUrl: `${base}/stab` },
      huggingface: { apiKey: 'k', baseUrl: `${base}/hf/models` },
      a1111: { baseUrl: `${base}/sd` },
      replicate: { apiKey: 'k', baseUrl: `${base}/rep`, model: 'owner/model', pollInterval: 200 },
      comfyui: { baseUrl: `${base}/comfy`, workflowDir: 'wf', workflowFile: 'basic.json', pollInterval: 200 },
    }, ['pollinations', 'openai', 'stability', 'huggingface', 'a1111', 'replicate', 'comfyui']);
    assert.equal(all.length, 7);
    for (const provider of all) {
      const bytes = await provider.generate(IMAGE_REQUEST);
      assert.equal(looksLikeImage(bytes), true, provider.id);
    }
    const sd = seen.find((s) => s.url === '/sd/sdapi/v1/txt2img');
    assert.deepEqual(
      Object.entries(JSON.parse(sd?.body ?? '{}') as Record<string, unknown>).filter(([k]) => ['prompt', 'negative_prompt', 'width', 'height', 'seed'].includes(k)),
      [['prompt', 'um gato'], ['negative_prompt', 'feio'], ['width', 512], ['height', 768], ['seed', 7]],
    );
  });

  it('comfyui: workflow ausente dá erro claro; sem marcadores localiza os nós', async () => {
    const [missing] = images({ comfyui: { baseUrl: `${base}/comfy`, workflowFile: 'nao-existe.json' } });
    await assert.rejects(() => missing?.generate(IMAGE_REQUEST) ?? Promise.reject(new Error('x')), /workflow não encontrado/);

    const filled = fillComfyWorkflow({
      '3': { class_type: 'KSampler', inputs: { seed: 0, steps: 1, cfg: 1, positive: ['6', 0], negative: ['7', 0] } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: 'x' } },
      '7': { class_type: 'CLIPTextEncode', inputs: { text: 'y' } },
      '5': { class_type: 'EmptyLatentImage', inputs: { width: 1, height: 1 } },
    }, IMAGE_REQUEST);
    assert.equal(filled['6']?.inputs?.['text'], 'um gato');
    assert.equal(filled['7']?.inputs?.['text'], 'feio');
    assert.deepEqual([filled['3']?.inputs?.['seed'], filled['3']?.inputs?.['steps'], filled['5']?.inputs?.['width'], filled['5']?.inputs?.['height']], [7, 20, 512, 768]);

    const marked = fillComfyWorkflow({ '1': { class_type: 'CLIPTextEncode', inputs: { text: 'arte de %prompt%, sem %negative%' } } }, IMAGE_REQUEST);
    assert.equal(marked['1']?.inputs?.['text'], 'arte de um gato, sem feio');
  });

  it('reconhece imagens pelo cabeçalho dos bytes', () => {
    assert.equal(looksLikeImage(png), true);
    assert.equal(looksLikeImage(Buffer.from('<html>erro</html>')), false);
    assert.equal(looksLikeImage(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')])), true);
  });
});
