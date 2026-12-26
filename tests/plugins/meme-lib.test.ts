import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';
import { COMMAND_REGISTRY } from '../../src/modules/commands/registry.js';
import { LIB_MEME_NAMES, renderLibMeme, resolveLibMeme } from '../../src/modules/commands/meme/lib-memes.js';
import { CANVAS_MANUAL_MEMES } from '../../src/modules/commands/meme/canvas.service.js';

function sampleAvatar(): Buffer {
  const canvas = createCanvas(256, 256);
  const ctx    = canvas.getContext('2d');
  ctx.fillStyle = '#4488ee';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(128, 110, 50, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(78, 170, 100, 70);
  return canvas.toBuffer('image/png');
}

describe('memes de biblioteca', () => {
  it('todo nome tratado está no registro de comandos', () => {
    const aliases = new Set(COMMAND_REGISTRY['Meme']!.alias);
    const missing = [...LIB_MEME_NAMES, ...CANVAS_MANUAL_MEMES].filter((name) => !aliases.has(name));
    assert.deepEqual(missing, []);
  });

  it('apelidos apontam para memes existentes', () => {
    for (const name of LIB_MEME_NAMES) assert.notEqual(resolveLibMeme(name), null, name);
  });

  it('gera uma imagem válida para cada meme', { timeout: 120_000 }, async () => {
    const avatar = sampleAvatar();
    const failed: string[] = [];
    for (const name of new Set([...LIB_MEME_NAMES].map((n) => resolveLibMeme(n)!.key))) {
      try {
        const result = await renderLibMeme(name, [avatar, avatar, avatar], { text: '', flags: new Set() });
        const meta   = await sharp(result.buffer).metadata();
        assert.ok((meta.width ?? 0) > 0 && (meta.height ?? 0) > 0, name);
      } catch (err) {
        failed.push(`${name}: ${String(err).slice(0, 80)}`);
      }
    }
    assert.deepEqual(failed, []);
  });
});
