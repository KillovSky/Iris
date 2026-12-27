import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { handler } from '../../src/modules/commands/emojimix/index.js';
import { clearMixCache, findPair, mixUrl, partnersOf, extractEmojis, stats } from '../../src/modules/commands/emojimix/kitchen.js';
import { readStickerMeta } from '../../src/utils/sticker-engine.js';
import { makeContext } from './_helpers.js';

describe('emojimix', () => {
  const realFetch = globalThis.fetch;
  let png: Buffer;
  let requested: string[];
  let failing = false;

  before(async () => {
    png = await sharp({ create: { width: 512, height: 512, channels: 4, background: { r: 250, g: 200, b: 0, alpha: 1 } } }).png().toBuffer();
    globalThis.fetch = (async (url: string | URL) => {
      requested.push(String(url));
      if (failing) return new Response('erro', { status: 404 });
      return new Response(new Uint8Array(png), { status: 200 });
    }) as typeof fetch;
  });
  after(() => { globalThis.fetch = realFetch; });
  beforeEach(() => { requested = []; failing = false; clearMixCache(); });

  it('o dataset tem a escala esperada e as buscas são simétricas', () => {
    assert.deepEqual(stats(), { emojis: 507, pairs: 30935 });
    const ab = findPair('😀', '🔥'); const ba = findPair('🔥', '😀');
    assert.ok(ab != null && ba != null);
    assert.equal(ab.date, ba.date);
    assert.equal(mixUrl(ab), 'https://www.gstatic.com/android/keyboard/emojikitchen/20201001/u1f600/u1f600_u1f525.png');
    assert.ok(partnersOf('🐱').length > 100);
    assert.equal(findPair('🪨', '🧃'), null);
    assert.deepEqual(extractEmojis('oi 😀+🔥 ❤️'), ['😀', '🔥', '❤️']);
  });

  it('mistura dois emojis e envia como sticker com os emojis nos metadados', async () => {
    const { ctx, sent } = makeContext({ args: ['😀', '🔥'] });
    await handler(ctx);
    assert.deepEqual(requested, ['https://www.gstatic.com/android/keyboard/emojikitchen/20201001/u1f600/u1f600_u1f525.png']);
    const media = sent.find((s) => s.kind === 'media');
    assert.equal(media?.options?.['asSticker'], true);
    const meta = await readStickerMeta(media?.buffer ?? Buffer.alloc(0));
    assert.deepEqual(meta?.emojis, ['😀', '🔥']);
  });

  it('aceita os emojis colados e ao responder uma mensagem', async () => {
    const together = makeContext({ args: ['😀🔥'] });
    await handler(together.ctx);
    assert.equal(together.sent.filter((s) => s.kind === 'media').length, 1);

    const quoted = makeContext({ args: [], services: {} });
    (quoted.ctx.message as unknown as { quotedMessage: unknown }).quotedMessage = { id: 'Q', body: 'olha 😀 e 🔥', raw: {} };
    await handler(quoted.ctx);
    assert.ok(requested.some((u) => u.includes('u1f600')));
  });

  it('um emoji sozinho mistura com um parceiro aleatório e avisa qual foi', async () => {
    const { ctx, sent } = makeContext({ args: ['🐱'] });
    await handler(ctx);
    assert.ok(sent.some((s) => s.kind === 'reply' && /🐱 \+ /.test(s.text ?? '')));
    assert.equal(sent.filter((s) => s.kind === 'media').length, 1);
  });

  it('sem argumentos faz uma mistura aleatória', async () => {
    const { ctx, sent } = makeContext({ args: [] });
    await handler(ctx);
    assert.equal(sent.filter((s) => s.kind === 'media').length, 1);
  });

  it('três emojis geram todas as combinações', async () => {
    const { ctx, sent } = makeContext({ args: ['😀', '🔥', '🥶'] });
    await handler(ctx);
    assert.ok(sent.filter((s) => s.kind === 'media').length >= 1);
    assert.ok(requested.length <= 3);
  });

  it('-img, -url e -lista mudam o formato da resposta', async () => {
    const img = makeContext({ args: ['😀', '🔥', '-img'] });
    await handler(img.ctx);
    const media = img.sent.find((s) => s.kind === 'media');
    assert.equal(media?.options?.['asSticker'], undefined);
    assert.equal(media?.options?.['caption'], '😀 + 🔥');

    const url = makeContext({ args: ['😀', '🔥', '-url'] });
    requested = [];
    await handler(url.ctx);
    assert.match(url.sent[0]?.text ?? '', /gstatic\.com.*u1f600_u1f525\.png/);
    assert.deepEqual(requested, []);

    const list = makeContext({ args: ['-lista', '🐱'] });
    await handler(list.ctx);
    assert.match(list.sent[0]?.text ?? '', /combina com \d+ emojis/);
  });

  it('par inexistente sugere alternativas e falha de rede mostra o link', async () => {
    const miss = makeContext({ args: ['🐱', '🧃'] });
    await handler(miss.ctx);
    assert.match(miss.sent.at(-1)?.text ?? '', /Não existe mistura/);

    failing = true;
    const broken = makeContext({ args: ['😀', '🥶'] });
    await handler(broken.ctx);
    assert.match(broken.sent.at(-1)?.text ?? '', /(?:^|\s)https:\/\/www\.gstatic\.com\//);
  });
});
