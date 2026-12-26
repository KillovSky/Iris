import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { handler } from '../../src/modules/commands/sticker/index.js';
import { readStickerMeta, ffmpegPath } from '../../src/utils/sticker-engine.js';
import { makeContext } from './_helpers.js';

describe('comando sticker', () => {
  let png: Buffer; let video: Buffer; let audio: Buffer;

  before(async () => {
    png = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#3a7bd5' } }).png().toBuffer();
    const dir = mkdtempSync(join(tmpdir(), 'iris-cmd-'));
    const bin = ffmpegPath() ?? 'ffmpeg';
    const run = (name: string, args: string[]): Buffer => { execFileSync(bin, ['-y', '-loglevel', 'error', ...args, join(dir, name)]); return readFileSync(join(dir, name)); };
    video = run('v.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=240x240:rate=15:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=2', '-shortest', '-pix_fmt', 'yuv420p']);
    audio = run('a.ogg', ['-f', 'lavfi', '-i', 'sine=frequency=550:duration=3', '-c:a', 'libopus']);
    rmSync(dir, { recursive: true, force: true });
  });

  it('cria um sticker de imagem com pacote e autor', async () => {
    const { ctx, sent } = makeContext({ args: ['-circle', '-text', 'oi', 'gente', '-emoji', '😀🔥'], media: { buffer: png, type: 'image', mimetype: 'image/png' }, pushName: 'Beto' });
    await handler(ctx);
    const media = sent.find((s) => s.kind === 'media');
    assert.ok(media?.buffer != null);
    assert.equal(media.options?.['asSticker'], true);
    const meta = await readStickerMeta(media.buffer);
    assert.deepEqual([meta?.pack, meta?.author, meta?.emojis], ['Íris', 'Beto', ['😀', '🔥']]);
  });

  it('transforma vídeo em sticker animado', { timeout: 90_000 }, async () => {
    const { ctx, sent } = makeContext({ args: ['-rounded', '-speed', '2'], media: { buffer: video, type: 'video', mimetype: 'video/mp4' } });
    await handler(ctx);
    const media = sent.find((s) => s.kind === 'media');
    assert.equal((await readStickerMeta(media?.buffer ?? Buffer.alloc(0)))?.animated, true);
  });

  it('-saudio usa o áudio do próprio vídeo', { timeout: 90_000 }, async () => {
    const { ctx, sent } = makeContext({ args: ['-saudio'], media: { buffer: video, type: 'video', mimetype: 'video/mp4' } });
    await handler(ctx);
    const sound = sent.find((s) => s.kind === 'sound')?.sound;
    assert.ok(sound != null);
    assert.equal(sound.opus.toString('ascii', 0, 4), 'OggS');
    assert.ok(sound.seconds >= 1 && sound.seconds <= 2);
    assert.equal(sent.some((s) => s.kind === 'media'), false);
  });

  it('-saudio junta imagem e áudio citado', { timeout: 90_000 }, async () => {
    const { ctx, sent } = makeContext({
      args: ['-saudio', '3'], media: { buffer: png, type: 'image', mimetype: 'image/png' },
      quoted: { buffer: audio, type: 'audio', mimetype: 'audio/ogg; codecs=opus' },
    });
    await handler(ctx);
    const sound = sent.find((s) => s.kind === 'sound')?.sound;
    assert.ok(sound != null, JSON.stringify(sent.map((s) => s.text ?? s.kind)));
    assert.equal(sound.seconds, 3);
  });

  it('-saudio sem nenhum áudio avisa e envia a figurinha comum', async () => {
    const { ctx, sent } = makeContext({ args: ['-saudio'], media: { buffer: png, type: 'image', mimetype: 'image/png' } });
    await handler(ctx);
    assert.ok(sent.some((s) => s.kind === 'reply' && /áudio/.test(s.text ?? '')));
    assert.ok(sent.some((s) => s.kind === 'media'));
  });

  it('rename troca só os metadados de um sticker animado', { timeout: 90_000 }, async () => {
    const first = makeContext({ args: [], media: { buffer: video, type: 'video', mimetype: 'video/mp4' } });
    await handler(first.ctx);
    const original = first.sent.find((s) => s.kind === 'media')?.buffer ?? Buffer.alloc(0);
    const { ctx, sent } = makeContext({ command: 'rename', args: ['-custom', 'Novo|Dono'], media: { buffer: original, type: 'sticker', mimetype: 'image/webp' } });
    await handler(ctx);
    const meta = await readStickerMeta(sent.find((s) => s.kind === 'media')?.buffer ?? Buffer.alloc(0));
    assert.deepEqual([meta?.pack, meta?.author, meta?.animated], ['Novo', 'Dono', true]);
  });

  it('info mostra os dados do sticker citado e a ajuda funciona', async () => {
    const made = makeContext({ args: ['-custom', 'Pack X|Autor Y'], media: { buffer: png, type: 'image', mimetype: 'image/png' } });
    await handler(made.ctx);
    const sticker = made.sent.find((s) => s.kind === 'media')?.buffer ?? Buffer.alloc(0);
    const info = makeContext({ args: ['info'], quoted: { buffer: sticker, type: 'sticker', mimetype: 'image/webp' } });
    await handler(info.ctx);
    assert.match(info.sent.find((s) => s.kind === 'reply')?.text ?? '', /Pack X/);
    const help = makeContext({ args: ['help'] });
    await handler(help.ctx);
    assert.match(help.sent[0]?.text ?? '', /-saudio/);
  });

  it('sem mídia orienta o usuário', async () => {
    const { ctx, sent } = makeContext({ args: [] });
    await handler(ctx);
    assert.match(sent[0]?.text ?? '', /imagem, vídeo ou GIF/);
  });
});
