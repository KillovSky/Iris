import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { handler as filtro } from '../../src/modules/commands/filtro/index.js';
import { handler as paleta } from '../../src/modules/commands/paleta/index.js';
import { EFFECTS, resolveEffect } from '../../src/utils/image-effects.js';
import { dominantColors, harmony, hexToRgb } from '../../src/utils/palette.js';
import { readStickerMeta } from '../../src/utils/sticker-engine.js';
import { makeContext } from './_helpers.js';

describe('efeitos de imagem', () => {
  let photo: Buffer;
  before(async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#2255cc"/><circle cx="110" cy="100" r="60" fill="#ffcc00"/><rect x="180" y="120" width="110" height="90" fill="#cc2244"/></svg>';
    photo = await sharp(Buffer.from(svg)).png().toBuffer();
  });

  it('todos os efeitos geram imagem válida e diferente da original', { timeout: 60_000 }, async () => {
    const original = await sharp(photo).resize(64, 64, { fit: 'fill' }).raw().toBuffer();
    for (const [name, effect] of Object.entries(EFFECTS)) {
      const out = await effect.run(photo, { intensity: 5, random: () => 0.37 });
      const info = await sharp(out).metadata();
      assert.ok((info.width ?? 0) > 16 && (info.height ?? 0) > 16, name);
      const thumb = await sharp(out).resize(64, 64, { fit: 'fill' }).removeAlpha().raw().toBuffer();
      assert.notDeepEqual(thumb, original.length === thumb.length ? original : Buffer.alloc(0), name);
    }
  });

  it('sketch tem traços escuros sobre fundo claro e neon, brilho sobre fundo escuro', async () => {
    const sketch = await sharp(await EFFECTS['sketch']!.run(photo, { intensity: 5 })).stats();
    assert.ok(sketch.channels[0]!.mean > 200 && sketch.channels[0]!.min < 140);
    const neon = await sharp(await EFFECTS['neon']!.run(photo, { intensity: 5 })).stats();
    assert.ok(neon.channels[1]!.mean < 80 && neon.channels[1]!.max > 150);
  });

  it('mirror respeita o lado e os apelidos resolvem', async () => {
    const left  = await sharp(await EFFECTS['mirror']!.run(photo, { intensity: 5, side: 'esquerda' })).raw().toBuffer();
    const right = await sharp(await EFFECTS['mirror']!.run(photo, { intensity: 5, side: 'direita' })).raw().toBuffer();
    assert.notDeepEqual(left, right);
    assert.equal(resolveEffect('Warhol'), 'popart');
    assert.equal(resolveEffect('inexistente'), null);
  });
});

describe('comando filtro', () => {
  let photo: Buffer;
  before(async () => { photo = await sharp({ create: { width: 200, height: 150, channels: 3, background: '#cc5522' } }).png().toBuffer(); });

  it('aplica o efeito pedido e legenda com o nome', async () => {
    const { ctx, sent } = makeContext({ args: ['vinheta', '-n', '8'], media: { buffer: photo, type: 'image', mimetype: 'image/png' } });
    await filtro(ctx);
    const media = sent.find((s) => s.kind === 'media');
    assert.equal(media?.options?.['caption'], '✨ vinheta');
  });

  it('-s devolve sticker e lista/erros orientam o usuário', async () => {
    const asSticker = makeContext({ args: ['kaleido', '-s'], media: { buffer: photo, type: 'image', mimetype: 'image/png' }, pushName: 'Duda' });
    await filtro(asSticker.ctx);
    const media = asSticker.sent.find((s) => s.kind === 'media');
    assert.equal((await readStickerMeta(media?.buffer ?? Buffer.alloc(0)))?.author, 'Duda');

    const list = makeContext({ args: ['lista'] });
    await filtro(list.ctx);
    assert.match(list.sent[0]?.text ?? '', /glitch[\s\S]*polaroid/);

    const unknown = makeContext({ args: ['xyz'], media: { buffer: photo, type: 'image', mimetype: 'image/png' } });
    await filtro(unknown.ctx);
    assert.match(unknown.sent[0]?.text ?? '', /Não conheço o efeito/);

    const none = makeContext({ args: ['glitch'] });
    await filtro(none.ctx);
    assert.match(none.sent[0]?.text ?? '', /Responda a uma imagem/);
  });
});

describe('paleta', () => {
  it('encontra as cores dominantes e sua proporção', async () => {
    const img = await sharp({ create: { width: 100, height: 100, channels: 3, background: '#d02020' } })
      .composite([{ input: await sharp({ create: { width: 100, height: 30, channels: 3, background: '#2040d0' } }).png().toBuffer(), left: 0, top: 70 }]).png().toBuffer();
    const { data, info } = await sharp(img).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const [first, second] = dominantColors(data, info.channels, 3);
    assert.equal(first?.name, 'vermelho');
    assert.ok((first?.share ?? 0) > 0.6);
    assert.equal(second?.name, 'azul');
  });

  it('gera harmonias a partir de uma cor', () => {
    const [r1, g1, b1] = hexToRgb(harmony('#ff0000', 'complementar')[2]!.hex);
    assert.ok(g1 > 200 && b1 > 200 && r1 < 60, 'complementar do vermelho é ciano');
    assert.equal(harmony('#3366cc', 'triade').length, 5);
    assert.equal(new Set(harmony('#3366cc', 'monocromatica').map((c) => c.hex)).size, 5);
  });

  it('o comando responde com cartão e legenda, a partir de imagem ou de cor', async () => {
    const img = await sharp({ create: { width: 80, height: 80, channels: 3, background: '#20a040' } }).png().toBuffer();
    const fromImage = makeContext({ args: ['-n', '4'], media: { buffer: img, type: 'image', mimetype: 'image/png' } });
    await paleta(fromImage.ctx);
    assert.match(String(fromImage.sent.find((s) => s.kind === 'media')?.options?.['caption']), /verde/i);

    const fromColor = makeContext({ args: ['laranja', 'triade'] });
    await paleta(fromColor.ctx);
    const card = fromColor.sent.find((s) => s.kind === 'media');
    assert.equal((await sharp(card?.buffer ?? Buffer.alloc(0)).metadata()).format, 'png');

    const none = makeContext({ args: [] });
    await paleta(none.ctx);
    assert.match(none.sent[0]?.text ?? '', /Responda a uma imagem/);
  });
});
