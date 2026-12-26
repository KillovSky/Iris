import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handler, speech } from '../../src/modules/commands/vozfig/index.js';
import { detectKind, ffmpegPath, readStickerMeta } from '../../src/utils/sticker-engine.js';
import { makeContext } from './_helpers.js';

describe('comando vozfig', () => {
  let mp3: Buffer;
  const original = speech.synthesize;
  const calls: { lang: string; text: string }[] = [];

  before(() => {
    const dir = mkdtempSync(join(tmpdir(), 'iris-vozfig-'));
    execFileSync(ffmpegPath() ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=2', '-c:a', 'libmp3lame', join(dir, 'voz.mp3')]);
    mp3 = readFileSync(join(dir, 'voz.mp3'));
    rmSync(dir, { recursive: true, force: true });
  });

  after(() => { speech.synthesize = original; });

  const useStub = (result: Buffer | null = mp3): void => {
    calls.length = 0;
    speech.synthesize = async (lang, text) => { calls.push({ lang, text }); return result; };
  };

  it('envia o cartão com a voz como sound sticker', { timeout: 60_000 }, async () => {
    useStub();
    const { ctx, sent } = makeContext({ args: ['bom', 'dia,', 'grupo'], pushName: 'Caio' });
    await handler(ctx);
    const sound = sent.find((s) => s.kind === 'sound')?.sound;
    assert.ok(sound != null);
    assert.equal(sound.opus.toString('ascii', 0, 4), 'OggS');
    assert.ok(sound.seconds >= 1 && sound.seconds <= 5);
    assert.equal(detectKind(sound.webp), 'static');
    const meta = await readStickerMeta(sound.webp);
    assert.deepEqual([meta?.pack, meta?.author], ['Íris', 'Caio']);
    assert.deepEqual(calls, [{ lang: 'pt', text: 'bom dia, grupo' }]);
  });

  it('aceita idioma e cor sem engolir o texto', { timeout: 60_000 }, async () => {
    useStub();
    const { ctx, sent } = makeContext({ args: ['-lang', 'en', '-cor', 'azul', 'hello', 'there'] });
    await handler(ctx);
    assert.deepEqual(calls, [{ lang: 'en', text: 'hello there' }]);
    assert.ok(sent.some((s) => s.kind === 'sound'));
  });

  it('usa o texto da mensagem citada', { timeout: 60_000 }, async () => {
    useStub();
    const { ctx, sent } = makeContext({ args: [] });
    (ctx.message as unknown as { quotedMessage: unknown }).quotedMessage = { id: 'Q', body: 'texto citado', raw: {} };
    await handler(ctx);
    assert.equal(calls[0]?.text, 'texto citado');
    assert.ok(sent.some((s) => s.kind === 'sound'));
  });

  it('pede o texto, recusa textos longos e mostra a ajuda', async () => {
    useStub();
    const empty = makeContext({ args: [] });
    await handler(empty.ctx);
    assert.match(empty.sent[0]?.text ?? '', /Escreva o texto/);

    const long = makeContext({ args: ['a'.repeat(81)] });
    await handler(long.ctx);
    assert.match(long.sent[0]?.text ?? '', /80 caracteres/);

    const help = makeContext({ args: ['help'] });
    await handler(help.ctx);
    assert.match(help.sent[0]?.text ?? '', /Figurinha falada/);
    assert.equal(calls.length, 0);
  });

  it('avisa quando a voz não pode ser gerada', async () => {
    useStub(null);
    const { ctx, sent } = makeContext({ args: ['oi'] });
    await handler(ctx);
    assert.ok(sent.some((s) => s.kind === 'reply' && /voz/.test(s.text ?? '')));
    assert.equal(sent.some((s) => s.kind === 'sound' || s.kind === 'media'), false);
  });

  it('cai para figurinha comum se o sound sticker falhar', { timeout: 60_000 }, async () => {
    useStub();
    const { ctx, sent } = makeContext({ args: ['oi', 'gente'] });
    (ctx.session as unknown as { sendSoundSticker: () => Promise<string> }).sendSoundSticker = async () => { throw new Error('sem suporte'); };
    await handler(ctx);
    const media = sent.find((s) => s.kind === 'media');
    assert.equal(media?.options?.['asSticker'], true);
    assert.ok(sent.some((s) => s.kind === 'reply' && /sem áudio/.test(s.text ?? '')));
  });
});
