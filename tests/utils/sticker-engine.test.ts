import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  buildSticker, detectKind, extractOpus, ffmpegPath, readStickerMeta, setStickerMeta, stickerToMedia,
} from '../../src/utils/sticker-engine.js';

const META = { pack: 'Pacote Teste', author: 'Autora', emojis: ['😀'] };

describe('sticker-engine', () => {
  let png: Buffer;
  let jpg: Buffer;
  let gif: Buffer;
  let video: Buffer;
  let silentVideo: Buffer;

  before(() => {
    const dir = mkdtempSync(join(tmpdir(), 'iris-test-media-'));
    const bin = ffmpegPath() ?? 'ffmpeg';
    const make = (name: string, args: string[]): Buffer => {
      execFileSync(bin, ['-y', '-loglevel', 'error', ...args, join(dir, name)]);
      return readFileSync(join(dir, name));
    };
    gif         = make('a.gif', ['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10:duration=1']);
    video       = make('a.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-shortest', '-pix_fmt', 'yuv420p']);
    silentVideo = make('b.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15:duration=1', '-pix_fmt', 'yuv420p']);
    rmSync(dir, { recursive: true, force: true });
  });

  before(async () => {
    const base = sharp({ create: { width: 300, height: 200, channels: 4, background: { r: 200, g: 40, b: 40, alpha: 1 } } });
    png = await base.clone().png().toBuffer();
    jpg = await base.clone().jpeg().toBuffer();
  });

  it('reconhece o tipo da mídia', async () => {
    assert.equal(detectKind(png), 'static');
    assert.equal(detectKind(jpg), 'static');
    assert.equal(detectKind(gif), 'animated-gif');
    assert.equal(detectKind(video), 'video');
    assert.equal(detectKind(Buffer.from('lixo qualquer aqui')), 'unknown');
  });

  it('gera sticker estático 512x512 com metadados, em todas as formas', async () => {
    for (const shape of ['default', 'crop', 'full', 'circle', 'rounded'] as const) {
      const out = await buildSticker(png, { ...META, shape });
      const info = await sharp(out.buffer).metadata();
      assert.equal(out.animated, false, shape);
      assert.equal(info.format, 'webp', shape);
      assert.deepEqual([info.width, info.height], [512, 512], shape);
      assert.ok(out.buffer.length <= 100 * 1024, `${shape}: ${String(out.buffer.length)} bytes`);
      const meta = await readStickerMeta(out.buffer);
      assert.equal(meta?.pack, 'Pacote Teste');
      assert.equal(meta?.author, 'Autora');
      assert.deepEqual(meta?.emojis, ['😀']);
    }
  });

  it('círculo deixa os cantos transparentes e o centro opaco', async () => {
    const { buffer } = await buildSticker(png, { ...META, shape: 'circle' });
    const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const alphaAt = (x: number, y: number): number => data[(y * info.width + x) * info.channels + 3] ?? 0;
    assert.equal(alphaAt(2, 2), 0);
    assert.equal(alphaAt(256, 256), 255);
  });

  it('desenha legenda e aplica efeitos sem quebrar', async () => {
    const plain = await buildSticker(png, { ...META, shape: 'full' });
    const captioned = await buildSticker(png, { ...META, shape: 'full', text: 'Olá mundo', grayscale: true, flip: true });
    assert.notDeepEqual(plain.buffer, captioned.buffer);
  });

  it('converte GIF e vídeo em sticker animado dentro do limite do WhatsApp', { timeout: 120_000 }, async () => {
    for (const [name, input] of [['gif', gif], ['video', video]] as const) {
      const out = await buildSticker(input, { ...META, shape: 'circle', text: 'teste', speed: 2 });
      assert.equal(out.animated, true, name);
      assert.ok(out.buffer.length <= 1024 * 1024, `${name}: ${String(out.buffer.length)} bytes`);
      const meta = await readStickerMeta(out.buffer);
      assert.equal(meta?.animated, true, name);
      assert.equal(meta?.pack, 'Pacote Teste');
    }
  });

  it('troca os metadados de um sticker animado sem recodificar', { timeout: 60_000 }, async () => {
    const original = await buildSticker(video, META);
    const renamed  = await setStickerMeta(original.buffer, { pack: 'Novo', author: 'Outro' });
    const meta     = await readStickerMeta(renamed);
    assert.equal(meta?.pack, 'Novo');
    assert.equal(meta?.animated, true);
  });

  it('extrai o áudio em Opus e avisa quando não há áudio', { timeout: 60_000 }, async () => {
    const audio = await extractOpus(video, 5);
    assert.ok(audio != null && audio.opus.length > 0);
    assert.equal(audio.opus.toString('ascii', 0, 4), 'OggS');
    assert.ok(audio.seconds >= 1 && audio.seconds <= 5);
    assert.equal(await extractOpus(silentVideo, 5), null);
  });

  it('converte sticker de volta para PNG ou MP4', { timeout: 120_000 }, async () => {
    const still = await buildSticker(png, META);
    assert.equal((await stickerToMedia(still.buffer)).mimetype, 'image/png');
    const moving = await buildSticker(video, META);
    const out = await stickerToMedia(moving.buffer);
    assert.equal(out.mimetype, 'video/mp4');
    assert.ok(out.buffer.length > 1000);
  });

  it('quantidade de quadros e atraso acompanham -speed e -reverse', { timeout: 120_000 }, async () => {
    const normal = await buildSticker(video, META);
    const fast   = await buildSticker(video, { ...META, speed: 2, reverse: true });
    const info   = async (buf: Buffer): Promise<{ pages: number; delays: number[] }> => {
      const m = await sharp(buf, { animated: true }).metadata();
      return { pages: m.pages ?? 1, delays: m.delay ?? [] };
    };
    const a = await info(normal.buffer);
    const b = await info(fast.buffer);
    assert.ok(a.pages >= 25 && a.pages <= 31, `normal: ${String(a.pages)} quadros`);
    assert.ok(b.pages >= 13 && b.pages <= 16, `2x: ${String(b.pages)} quadros`);
    assert.equal(new Set(b.delays).size, 1, 'atraso constante, sem quadros repetidos fundidos');
  });

  it('não depende de libwebp_anim nem de libopus no ffmpeg', { timeout: 120_000, skip: process.platform === 'win32' }, async () => {
    const real = ffmpegPath() ?? 'ffmpeg';
    const dir  = mkdtempSync(join(tmpdir(), 'iris-test-ffmpeg-'));
    const stub = join(dir, 'ffmpeg');
    writeFileSync(stub, [
      '#!/bin/sh',
      'for a in "$@"; do',
      '  case "$a" in',
      '    libwebp|libwebp_anim|libopus) echo "Unknown encoder \'$a\'" >&2; exit 1;;',
      '  esac',
      'done',
      `exec "${real}" "$@"`,
      '',
    ].join('\n'));
    chmodSync(stub, 0o755);
    const previous = process.env['FFMPEG_PATH'];
    process.env['FFMPEG_PATH'] = stub;
    try {
      const out = await buildSticker(video, { ...META, shape: 'circle', text: 'sem webp' });
      assert.equal(out.animated, true);
      assert.equal((await readStickerMeta(out.buffer))?.animated, true);
      const audio = await extractOpus(video, 3);
      assert.ok(audio != null && audio.opus.toString('ascii', 0, 4) === 'OggS');
    } finally {
      if (previous == null) delete process.env['FFMPEG_PATH']; else process.env['FFMPEG_PATH'] = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
