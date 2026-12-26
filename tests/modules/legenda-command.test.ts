import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { handler } from '../../src/modules/commands/legenda/index.js';
import { ffmpegPath, readStickerMeta, videoSize } from '../../src/utils/sticker-engine.js';
import { makeContext } from './_helpers.js';

describe('comando legenda', () => {
  let png: Buffer; let gif: Buffer; let video: Buffer;
  before(async () => {
    png = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#556b2f' } }).png().toBuffer();
    const dir = mkdtempSync(join(tmpdir(), 'iris-leg-'));
    const make = (name: string, args: string[]): Buffer => { execFileSync(ffmpegPath() ?? 'ffmpeg', ['-y', '-loglevel', 'error', ...args, join(dir, name)]); return readFileSync(join(dir, name)); };
    gif   = make('a.gif', ['-f', 'lavfi', '-i', 'testsrc=size=200x120:rate=8:duration=1']);
    video = make('a.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15:duration=1', '-f', 'lavfi', '-i', 'sine=duration=1', '-shortest', '-pix_fmt', 'yuv420p']);
    rmSync(dir, { recursive: true, force: true });
  });

  it('desenha a legenda em imagem, mantendo as dimensões', async () => {
    const plain = await sharp(png).png().toBuffer();
    const { ctx, sent } = makeContext({ args: ['quando', 'funciona', '|', 'de', 'primeira', '-cor', 'amarelo'], media: { buffer: png, type: 'image', mimetype: 'image/png' } });
    await handler(ctx);
    const out = sent.find((s) => s.kind === 'media')?.buffer;
    assert.ok(out != null);
    const info = await sharp(out).metadata();
    assert.deepEqual([info.width, info.height], [640, 360]);
    assert.notDeepEqual(await sharp(out).raw().toBuffer(), await sharp(plain).raw().toBuffer());
  });

  it('-s devolve sticker com metadados', async () => {
    const { ctx, sent } = makeContext({ args: ['oi', '-s'], media: { buffer: png, type: 'image', mimetype: 'image/png' }, pushName: 'Caio' });
    await handler(ctx);
    const media = sent.find((s) => s.kind === 'media');
    assert.equal(media?.options?.['asSticker'], true);
    assert.equal((await readStickerMeta(media?.buffer ?? Buffer.alloc(0)))?.author, 'Caio');
  });

  it('legenda vídeo e GIF e devolve MP4 do mesmo tamanho', { timeout: 120_000 }, async () => {
    for (const [type, input, size] of [['video', video, [320, 180]], ['image', gif, [200, 120]]] as const) {
      const { ctx, sent } = makeContext({ args: ['teste', '|', 'baixo'], media: { buffer: input, type, mimetype: type === 'video' ? 'video/mp4' : 'image/gif' } });
      await handler(ctx);
      const out = sent.find((s) => s.kind === 'media');
      assert.equal(out?.options?.['mimetype'], 'video/mp4');
      assert.deepEqual(Object.values((await videoSize(out?.buffer ?? Buffer.alloc(0))) ?? {}), size);
    }
  });

  it('exige texto e mídia', async () => {
    const noText = makeContext({ args: [], media: { buffer: png, type: 'image', mimetype: 'image/png' } });
    await handler(noText.ctx);
    assert.match(noText.sent[0]?.text ?? '', /Escreva a legenda/);
    const noMedia = makeContext({ args: ['oi'] });
    await handler(noMedia.ctx);
    assert.match(noMedia.sent[0]?.text ?? '', /Responda a uma imagem/);
  });
});
