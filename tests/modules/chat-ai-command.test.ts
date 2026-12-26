import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import chat from '../../src/modules/commands/chat/index.js';
import { parseChatArgs, parseSize, splitMessage } from '../../src/modules/commands/chat/parse.js';
import type { AskResult, IAi, ImagineResult } from '../../src/plugins/ai/index.js';
import { readStickerMeta } from '../../src/utils/sticker-engine.js';
import { makeContext, type HarnessOptions } from './_helpers.js';

const PNG = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#aa5522' } }).png().toBuffer();

function fakeAi(overrides: { ask?: AskResult; imagine?: ImagineResult } = {}) {
  const asks: { text: string; options: Parameters<IAi['ask']>[2] }[] = [];
  const imagines: { prompt: string; options: Parameters<IAi['imagine']>[2] }[] = [];
  const cleared: string[] = [];
  const ai: IAi = {
    ask: async (_u, text, options) => { asks.push({ text, options }); return overrides.ask ?? { ok: true, text: `resposta a: ${text}`, provider: 'fake' }; },
    imagine: async (_u, prompt, options) => { imagines.push({ prompt, options }); return overrides.imagine ?? { ok: true, buffer: PNG, provider: 'fake-img', local: false }; },
    clearHistory: (u) => { cleared.push(u); },
    status: () => ({ textEnabled: true, imageEnabled: true, text: [{ id: 'openai', vision: true, down: false }, { id: 'groq', vision: false, down: true }], image: [{ id: 'a1111', local: true, down: false }] }),
    complete: async () => null, generateImage: async () => null,
  };
  return { ai, asks, imagines, cleared };
}

async function run(options: HarnessOptions, ai?: IAi) {
  const { ctx, sent } = makeContext({ ...options, ...(ai != null ? { services: { 'iris/ai': ai } } : {}) });
  const session = ctx.session as unknown as Record<string, unknown>;
  session['sendPresence'] ??= async () => undefined;
  session['reactWork'] ??= async () => undefined;
  await chat.handler(ctx);
  return sent;
}

const replies = (sent: { kind: string; text?: string }[]): string[] => sent.filter((s) => s.kind === 'reply').map((s) => s.text ?? '');

describe('chat: leitura de argumentos', () => {
  it('escolhe o modo por flag ou pelo comando usado', () => {
    assert.equal(parseChatArgs(['oi']).mode, 'local');
    assert.equal(parseChatArgs(['-gpt', 'oi']).mode, 'gpt');
    assert.equal(parseChatArgs(['oi'], 'ia').mode, 'gpt');
    assert.equal(parseChatArgs(['gato'], 'imagine').mode, 'imagine');
    assert.equal(parseChatArgs(['-gpt', '-imagine', 'x']).mode, 'gpt+imagine');
    assert.equal(parseChatArgs(['-imagine', 'x'], 'ia').mode, 'gpt+imagine');
    assert.equal(parseChatArgs(['oi'], 'simsimi').mode, 'simsimi');
    assert.equal(parseChatArgs(['-tts', 'oi']).mode, 'tts');
  });

  it('lê tamanho, seed, provedor, sticker e o que evitar sem engolir o texto', () => {
    const r = parseChatArgs(['um', 'gato', '-size', '512x768', '-seed', '42', '-via', 'A1111', '-neg', 'feio', 'borrado', '-sticker'], 'imagine');
    assert.deepEqual([r.text, r.width, r.height, r.seed, r.via, r.negative, r.sticker], ['um gato', 512, 768, 42, 'a1111', 'feio borrado', true]);
    assert.equal(parseChatArgs(['-size', '999999', 'x']).width, undefined);
    assert.deepEqual(parseSize('768'), { width: 768, height: 768 });
    assert.equal(parseSize('abc'), null);
    assert.deepEqual([parseChatArgs(['-lang', 'en', 'hi']).lang, parseChatArgs(['-limpar']).clear, parseChatArgs(['-status']).status], ['en', true, true]);
  });

  it('divide mensagens longas em partes sem perder texto', () => {
    const text = Array.from({ length: 60 }, (_v, i) => `Parágrafo ${String(i)} com algum conteúdo para ocupar espaço.`).join('\n\n');
    const parts = splitMessage(text, 400);
    assert.ok(parts.length > 3 && parts.every((p) => p.length <= 400));
    assert.equal(parts.join(' ').replace(/\s+/g, ' '), text.replace(/\s+/g, ' '));
    assert.deepEqual(splitMessage('curto'), ['curto']);
  });
});

describe('chat: IA de texto', () => {
  it('!ia responde com o texto do serviço', async () => {
    const { ai, asks } = fakeAi();
    const sent = await run({ command: 'ia', args: ['quem', 'é', 'você?'] }, ai);
    assert.deepEqual(replies(sent), ['resposta a: quem é você?']);
    assert.deepEqual(asks[0]?.options?.images, []);
  });

  it('envia a imagem anexada como JPEG reduzido para a IA', async () => {
    const { ai, asks } = fakeAi();
    const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#223344' } }).png().toBuffer();
    const sent = await run({ command: 'ia', args: ['o', 'que', 'é', 'isso?'], media: { buffer: big, type: 'image', mimetype: 'image/png' } }, ai);
    assert.equal(replies(sent).length, 1);
    const image = asks[0]?.options?.images?.[0] as Buffer;
    const meta = await sharp(image).metadata();
    assert.deepEqual([meta.format, Math.max(meta.width ?? 0, meta.height ?? 0)], ['jpeg', 1024]);
  });

  it('mostra uma mensagem para cada motivo de falha', async () => {
    const cases: [AskResult, RegExp][] = [
      [{ ok: false, reason: 'disabled' }, /desligada/],
      [{ ok: false, reason: 'no_provider' }, /Nenhum provedor/],
      [{ ok: false, reason: 'no_vision' }, /entende imagens/],
      [{ ok: false, reason: 'cooldown', retryAfterMs: 2500 }, /em 3s/],
      [{ ok: false, reason: 'too_long' }, /1500/],
      [{ ok: false, reason: 'failed', detail: 'x' }, /não responderam/],
    ];
    for (const [result, pattern] of cases) {
      const text = replies(await run({ command: 'ia', args: ['oi'] }, fakeAi({ ask: result }).ai)).join('\n');
      assert.match(text, pattern, result.ok ? '' : result.reason);
    }
  });

  it('respostas longas saem em várias mensagens', async () => {
    const long = Array.from({ length: 200 }, (_v, i) => `Linha ${String(i)} de uma resposta bem comprida.`).join('\n');
    const sent = await run({ command: 'ia', args: ['conta'] }, fakeAi({ ask: { ok: true, text: long, provider: 'fake' } }).ai);
    assert.ok(replies(sent).length >= 3);
  });

  it('sem o plugin de IA o modo fica indisponível, sem quebrar', async () => {
    assert.match(replies(await run({ command: 'ia', args: ['oi'] })).join(), /não está disponível/);
  });

  it('-status e -clear', async () => {
    const { ai, cleared } = fakeAi();
    const status = replies(await run({ command: 'ia', args: ['-status'] }, ai)).join();
    assert.match(status, /Texto: openai, groq ⚠️/);
    assert.match(status, /Imagem: a1111/);
    await run({ command: 'ia', args: ['-clear'] }, ai);
    assert.deepEqual(cleared, ['5511999@s.whatsapp.net']);
  });
});

describe('chat: imagens', () => {
  it('!imagine passa tamanho, seed, negativo e provedor e envia com legenda', async () => {
    const { ai, imagines } = fakeAi();
    const sent = await run({ command: 'imagine', args: ['gato', 'astronauta', '-size', '512x768', '-seed', '7', '-neg', 'feio', '-via', 'a1111'] }, ai);
    assert.deepEqual(imagines[0], { prompt: 'gato astronauta', options: { width: 512, height: 768, seed: 7, negative: 'feio', via: 'a1111' } });
    const media = sent.find((s) => s.kind === 'media');
    assert.match(String(media?.options?.['caption']), /gato astronauta\n_fake-img_/);
  });

  it('-sticker devolve figurinha com pacote e autor', async () => {
    const sent = await run({ command: 'imagine', args: ['gato', '-sticker'], pushName: 'Bia' }, fakeAi().ai);
    const media = sent.find((s) => s.kind === 'media');
    assert.equal(media?.options?.['asSticker'], true);
    const meta = await readStickerMeta(media?.buffer ?? Buffer.alloc(0));
    assert.deepEqual([meta?.pack, meta?.author], ['Íris IA', 'Bia']);
  });

  it('-gpt -imagine pede o prompt à IA sem usar a memória e gera a imagem a partir dele', async () => {
    const { ai, asks, imagines } = fakeAi({ ask: { ok: true, text: 'a cat in a spacesuit, cinematic', provider: 'fake' } });
    const sent = await run({ command: 'chat', args: ['-gpt', '-imagine', 'gato', 'espacial'] }, ai);
    assert.equal(asks[0]?.options?.remember, false);
    assert.match(asks[0]?.options?.system ?? '', /prompt de geração de imagem/);
    assert.equal(imagines[0]?.prompt, 'a cat in a spacesuit, cinematic');
    assert.ok(sent.some((s) => s.kind === 'media'));
  });

  it('cada motivo de falha tem mensagem própria e nenhuma imagem é enviada', async () => {
    const cases: [ImagineResult, RegExp][] = [
      [{ ok: false, reason: 'disabled' }, /desligada/],
      [{ ok: false, reason: 'no_provider' }, /Nenhum gerador/],
      [{ ok: false, reason: 'cooldown', retryAfterMs: 4000 }, /4s/],
      [{ ok: false, reason: 'limit', retryAfterMs: 90 * 60_000 }, /90 min/],
      [{ ok: false, reason: 'blocked' }, /não é permitido/],
      [{ ok: false, reason: 'failed', detail: 'x' }, /Não consegui gerar/],
    ];
    for (const [result, pattern] of cases) {
      const sent = await run({ command: 'imagine', args: ['gato'] }, fakeAi({ imagine: result }).ai);
      assert.match(replies(sent).join('\n'), pattern, result.ok ? '' : result.reason);
      assert.equal(sent.some((s) => s.kind === 'media'), false);
    }
  });

  it('!imagine sem texto pede a descrição', async () => {
    assert.match(replies(await run({ command: 'imagine', args: [] }, fakeAi().ai)).join(), /Forneça uma mensagem/);
  });
});
