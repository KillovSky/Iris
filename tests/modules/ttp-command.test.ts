import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { handler } from '../../src/modules/commands/ttp/index.js';
import { readStickerMeta } from '../../src/utils/sticker-engine.js';
import { makeContext } from './_helpers.js';

const run = async (args: string[], command = 'ttp') => {
  const { ctx, sent } = makeContext({ args, command });
  await handler(ctx);
  return sent;
};

describe('comando ttp', () => {
  it('sticker estático com fundo transparente', async () => {
    const media = (await run(['Bom', 'dia'])).find((s) => s.kind === 'media');
    assert.equal(media?.options?.['asSticker'], true);
    const info = await readStickerMeta(media?.buffer ?? Buffer.alloc(0));
    assert.deepEqual([info?.pack, info?.animated], ['Íris TTP', false]);
    const { data, info: raw } = await sharp(media?.buffer).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
    assert.equal(data[3], 0, 'canto transparente');
    assert.equal(raw.width, 512);
  });

  it('-image devolve PNG', async () => {
    const media = (await run(['-image', '-bg', '#223344', 'oi'])).find((s) => s.kind === 'media');
    assert.equal(media?.options?.['mimetype'], 'image/png');
    const { data } = await sharp(media?.buffer).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
    assert.equal(data[3], 255, 'fundo pintado');
  });

  it('!attp e -anim geram sticker animado', { timeout: 60_000 }, async () => {
    const cases: [string[], string, number][] = [[['rodando'], 'attp', 10], [['-anim', 'tremer', 'calma'], 'ttp', 8], [['-anim', 'pulse', 'oi'], 'ttp', 12], [['-anim', 'blink', 'oi'], 'ttp', 8]];
    for (const [args, command, frames] of cases) {
      const media = (await run(args, command)).find((s) => s.kind === 'media');
      const info = await readStickerMeta(media?.buffer ?? Buffer.alloc(0));
      assert.equal(info?.animated, true, args.join(' '));
      // Quadros idênticos seguidos são fundidos pelo WebP, então vale a duração total.
      const delays = (await sharp(media?.buffer, { animated: true }).metadata()).delay ?? [];
      assert.equal(delays.reduce((a, b) => a + b, 0), frames * 100, args.join(' '));
    }
  });

  it('texto longo se ajusta ao quadro e aceita cor por nome', async () => {
    const media = (await run(['-color', 'azul', '-rotate', '-10', 'um', 'texto', 'bem', 'maior', 'para', 'testar', 'o', 'ajuste', 'automatico', 'do', 'tamanho'])).find((s) => s.kind === 'media');
    assert.ok(media?.buffer != null);
  });

  it('usa o texto citado, recusa texto enorme e mostra ajuda', async () => {
    const { ctx, sent } = makeContext({ args: [], command: 'ttp' });
    (ctx.message as unknown as { quotedMessage: unknown }).quotedMessage = { id: 'Q', body: 'do citado', raw: {} };
    await handler(ctx);
    assert.ok(sent.some((s) => s.kind === 'media'));
    assert.match((await run(['a'.repeat(201)])).find((s) => s.kind === 'reply')?.text ?? '', /200 caracteres/);
    assert.match((await run(['--help'])).find((s) => s.kind === 'reply')?.text ?? '', /TTP/);
    assert.match((await run([])).find((s) => s.kind === 'reply')?.text ?? '', /texto/i);
  });
});
