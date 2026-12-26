import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { handler } from '../../src/modules/commands/convert/index.js';
import { buildSticker, ffmpegPath } from '../../src/utils/sticker-engine.js';
import { makeContext } from './_helpers.js';

describe('comando convert com stickers', () => {
  let animated: Buffer;
  let still: Buffer;

  before(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'iris-conv-'));
    execFileSync(ffmpegPath() ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=200x200:rate=10:duration=1', '-pix_fmt', 'yuv420p', join(dir, 'v.mp4')]);
    const video = readFileSync(join(dir, 'v.mp4'));
    rmSync(dir, { recursive: true, force: true });
    const meta = { pack: 'Pacote', author: 'Dona', emojis: ['🔥'] };
    animated = (await buildSticker(video, meta)).buffer;
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#aa3355' } }).png().toBuffer();
    still = (await buildSticker(png, meta)).buffer;
  });

  const run = async (command: string, args: string[], buffer: Buffer) => {
    const { ctx, sent } = makeContext({ command, args, media: { buffer, type: 'sticker', mimetype: 'image/webp' } });
    await handler(ctx);
    return sent;
  };

  it('sticker animado vira MP4 ou GIF sem depender do plugin de mídia', { timeout: 90_000 }, async () => {
    for (const command of ['tovideo', 'togif']) {
      const media = (await run(command, [], animated)).find((s) => s.kind === 'media');
      assert.equal(media?.options?.['mimetype'], 'video/mp4', command);
      assert.equal(media?.options?.['asGif'], command === 'togif');
      assert.equal(media?.buffer?.toString('ascii', 4, 8), 'ftyp');
    }
  });

  it('sticker (estático ou animado) vira PNG', { timeout: 60_000 }, async () => {
    for (const input of [still, animated]) {
      const media = (await run('topng', ['--grayscale'], input)).find((s) => s.kind === 'media');
      assert.equal(media?.options?.['mimetype'], 'image/png');
      assert.equal((await sharp(media?.buffer).metadata()).format, 'png');
    }
  });

  it('--metadata mostra pacote, autor e emojis', async () => {
    const reply = (await run('convert', ['--metadata'], animated)).find((s) => s.kind === 'reply' && /pack/.test(s.text ?? ''));
    assert.ok(reply != null);
    assert.match(reply.text ?? '', /Pacote/);
    assert.match(reply.text ?? '', /Dona/);
    assert.match(reply.text ?? '', /animated:\* sim/);
  });
});
