import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSoundSticker, ensureSoundStickerPatch, webpInfo,
  type SoundStickerModule, type SoundStickerSocket,
} from '../../src/plugins/session/adapters/sound-sticker.js';

/** Lista os números dos campos de nível superior de uma mensagem protobuf. */
function topLevelFields(bytes: Uint8Array): number[] {
  const fields: number[] = [];
  let i = 0;
  const varint = (): number => {
    let result = 0; let shift = 0;
    for (;;) {
      const byte = bytes[i++] ?? 0;
      result += (byte & 0x7f) * 2 ** shift; shift += 7;
      if ((byte & 0x80) === 0) return result;
    }
  };
  while (i < bytes.length) {
    const tag = varint();
    fields.push(Math.floor(tag / 8));
    const wire = tag & 7;
    if (wire === 0) varint();
    else if (wire === 2) { const length = varint(); i += length; }
    else if (wire === 1) i += 8;
    else if (wire === 5) i += 4;
    else throw new Error(`wire type ${String(wire)}`);
  }
  return fields;
}

describe('sound sticker', () => {
  it('o Baileys instalado acrescenta os campos 134 e 26 apenas com o patch', async () => {
    const baileys = await import('baileys') as unknown as SoundStickerModule;
    const { Message } = baileys.proto;
    const sample = { audioStickerMessage: { message: { conversation: 'x' } } };
    const nativeBefore = Message.encode(sample).finish().length > 0;

    const patched = ensureSoundStickerPatch(Message);
    assert.equal(patched, !nativeBefore);
    assert.equal(ensureSoundStickerPatch(Message), patched, 'idempotente');

    assert.deepEqual(topLevelFields(Message.encode(sample).finish()), [134]);
    const sticker = Message.StickerMessage.encode({ mimetype: 'image/webp', audioMessage: { seconds: 3 } }).finish();
    assert.ok(topLevelFields(sticker).includes(26), 'StickerMessage.audioMessage (campo 26)');
  });

  it('não grava o sticker herdado no topo da mensagem', async () => {
    const baileys = await import('baileys') as unknown as SoundStickerModule;
    const uploads: string[] = [];
    const prepared = baileys.proto.Message.fromObject({ stickerMessage: { mimetype: 'image/webp', url: 'u', mediaKey: Buffer.alloc(32) } });
    const fake: SoundStickerModule = {
      proto: baileys.proto,
      prepareWAMessageMedia: async (content) => {
        uploads.push(Object.keys(content)[0] ?? '');
        if ('audio' in content) return { audioMessage: { url: 'a', mimetype: 'audio/ogg; codecs=opus', seconds: 4, mediaKey: Buffer.alloc(32), fileSha256: Buffer.alloc(32), fileLength: 9, extra: 'não vai' } } as never;
        return prepared as never;
      },
    };
    const sock: SoundStickerSocket = { waUploadToServer: {}, relayMessage: async () => 'ID' };

    const webp = Buffer.alloc(40);
    webp.write('RIFF', 0, 'ascii'); webp.write('WEBP', 8, 'ascii'); webp.write('VP8X', 12, 'ascii');
    webp[20] = 0x02; webp.writeUIntLE(511, 24, 3); webp.writeUIntLE(511, 27, 3);

    const message = await buildSoundSticker(fake, sock, { webp, opus: Buffer.from('OggS'), seconds: 4 });
    assert.deepEqual(uploads.sort(), ['audio', 'sticker']);
    const bytes = baileys.proto.Message.encode(message).finish();
    assert.deepEqual(topLevelFields(bytes).sort((a, b) => a - b), [35, 134]);

    const inner = (message as { audioStickerMessage: { message: { stickerMessage: Record<string, unknown> } } }).audioStickerMessage.message.stickerMessage;
    assert.equal(inner['isAnimated'], true);
    assert.equal(inner['width'], 512);
    assert.equal((inner['audioMessage'] as Record<string, unknown>)['seconds'], 4);
    assert.equal((inner['audioMessage'] as Record<string, unknown>)['extra'], undefined);
  });

  it('lê dimensões e animação do WebP', () => {
    const webp = Buffer.alloc(40);
    webp.write('RIFF', 0, 'ascii'); webp.write('WEBP', 8, 'ascii'); webp.write('VP8X', 12, 'ascii');
    webp.writeUIntLE(255, 24, 3); webp.writeUIntLE(127, 27, 3);
    assert.deepEqual(webpInfo(webp), { width: 256, height: 128, animated: false });
    assert.deepEqual(webpInfo(Buffer.alloc(8)), { width: 512, height: 512, animated: false });
  });
});
