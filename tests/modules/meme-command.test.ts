import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import memeModule from '../../src/modules/commands/meme/index.js';
import { readStickerMeta } from '../../src/utils/sticker-engine.js';
import { makeContext } from './_helpers.js';

describe('comando meme com -s', () => {
  let png: Buffer;
  before(async () => {
    png = await sharp({ create: { width: 200, height: 160, channels: 3, background: '#4488cc' } }).png().toBuffer();
  });

  const run = async (args: string[]) => {
    const { ctx, sent } = makeContext({ command: 'sepia', args, media: { buffer: png, type: 'image', mimetype: 'image/png' }, pushName: 'Duda' });
    (ctx.message as unknown as { raw: Record<string, unknown> }).raw = { downloadedMedia: png };
    await memeModule.handler(ctx);
    return sent.find((s) => s.kind === 'media');
  };

  it('sem -s devolve imagem com legenda', { timeout: 30_000 }, async () => {
    const media = await run([]);
    assert.ok(media?.buffer != null);
    assert.equal(media.options?.['asSticker'], undefined);
    assert.equal((await sharp(media.buffer).metadata()).format, 'png');
  });

  it('com -s devolve sticker com pacote e autor', { timeout: 30_000 }, async () => {
    const media = await run(['-s']);
    assert.equal(media?.options?.['asSticker'], true);
    const meta = await readStickerMeta(media?.buffer ?? Buffer.alloc(0));
    assert.deepEqual([meta?.pack, meta?.author], ['Íris', 'Duda']);
  });
});
