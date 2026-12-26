// Sound stickers: figurinhas com áudio, introduzidas pelo WhatsApp em novembro de 2026.

import { randomBytes } from 'node:crypto';

/** tag = (campo << 3) | wireType(2 = length-delimited) */
const TAG_AUDIO_STICKER = (134 << 3) | 2;
const TAG_STICKER_AUDIO = (26 << 3) | 2;

/** Campos do AudioMessage presentes nos sound stickers oficiais. */
const AUDIO_KEYS = [
  'url', 'mimetype', 'fileSha256', 'fileLength', 'seconds',
  'mediaKey', 'fileEncSha256', 'directPath', 'mediaKeyTimestamp',
] as const;

interface Writer {
  uint32(value: number): Writer;
  fork(): Writer;
  ldelim(): Writer;
  finish(): Uint8Array;
}
type EncodeFn = (message: object, writer?: Writer) => Writer;

interface ProtoType {
  encode: EncodeFn;
}

interface MessageClass extends ProtoType {
  StickerMessage: ProtoType;
  AudioMessage:   ProtoType;
  FutureProofMessage: ProtoType;
}

export interface SoundStickerModule {
  readonly proto: { Message: MessageClass };
  prepareWAMessageMedia(
    content: Record<string, unknown>,
    options: { upload: unknown },
  ): Promise<Record<string, Record<string, unknown>> & { constructor: unknown }>;
}

export interface SoundStickerSocket {
  readonly waUploadToServer: unknown;
  relayMessage(jid: string, message: object, options: Record<string, unknown>): Promise<string>;
}

export interface SoundStickerParams {
  readonly webp:    Buffer;
  readonly opus:    Buffer;
  readonly seconds: number;
  /** Mensagem a ser respondida (objeto `WAMessage` cru do Baileys). */
  readonly quoted?: { key?: { id?: string | null; remoteJid?: string | null; participant?: string | null }; message?: unknown };
}

const PATCH_FLAG = '__soundStickerPatched';
const CHECKED    = '__soundStickerChecked';

const hasOwn = (target: object | null | undefined, key: string): boolean =>
  target != null && Object.prototype.hasOwnProperty.call(target, key) && (target as Record<string, unknown>)[key] != null;

/** O encode do protobufjs só grava campos que são propriedade própria do objeto. */
function upstreamEncodes(type: ProtoType, sample: object): boolean {
  try { return type.encode(sample).finish().length > 0; }
  catch { return false; }
}

function patchEncode(type: ProtoType, field: string, tag: number, schema: ProtoType): void {
  const original = type.encode;
  if ((original as unknown as Record<string, unknown>)[PATCH_FLAG] === true) return;

  const patched = function encode(message: object, writer?: Writer): Writer {
    const out = original.call(type, message, writer);
    if (hasOwn(message, field)) {
      const nested = out.uint32(tag).fork();
      schema.encode((message as Record<string, object>)[field] as object, nested).ldelim();
    }
    return out;
  };
  Object.defineProperty(patched, PATCH_FLAG, { value: true });
  type.encode = patched;
}

/** Aplica o patch uma única vez. */
export function ensureSoundStickerPatch(Message: MessageClass): boolean {
  const flags = Message as unknown as Record<string, unknown>;
  if (flags[CHECKED] === true) return flags[PATCH_FLAG] === true;
  Object.defineProperty(Message, CHECKED, { value: true });

  const nativeSupport =
    upstreamEncodes(Message, { audioStickerMessage: { message: { conversation: 'x' } } }) &&
    upstreamEncodes(Message.StickerMessage, { audioMessage: { seconds: 1 } });
  if (nativeSupport) return false;

  patchEncode(Message, 'audioStickerMessage', TAG_AUDIO_STICKER, Message.FutureProofMessage);
  patchEncode(Message.StickerMessage, 'audioMessage', TAG_STICKER_AUDIO, Message.AudioMessage);
  Object.defineProperty(Message, PATCH_FLAG, { value: true });
  return true;
}

/** Lê dimensões e a flag de animação do cabeçalho VP8X de um WebP. */
export function webpInfo(buf: Buffer): { width: number; height: number; animated: boolean } {
  const info = { width: 512, height: 512, animated: false };
  const isWebp = buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  if (isWebp && buf.toString('ascii', 12, 16) === 'VP8X') {
    info.animated = ((buf[20] ?? 0) & 0x02) !== 0;
    info.width    = 1 + buf.readUIntLE(24, 3);
    info.height   = 1 + buf.readUIntLE(27, 3);
  }
  return info;
}

function pick(source: Record<string, unknown> | undefined, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(keys.filter((k) => source?.[k] != null).map((k) => [k, source?.[k]]));
}

/**
 * Monta, sem enviar, a mensagem de sound sticker: sobe o sticker e o áudio e aninha o áudio dentro do
 * sticker.
 */
export async function buildSoundSticker(
  baileys: SoundStickerModule,
  sock:    SoundStickerSocket,
  params:  SoundStickerParams,
): Promise<object> {
  if (!Buffer.isBuffer(params.webp)) throw new TypeError('webp deve ser um Buffer');
  if (!Buffer.isBuffer(params.opus)) throw new TypeError('opus deve ser um Buffer');

  const upload = sock.waUploadToServer;
  const [sticker, audio] = await Promise.all([
    baileys.prepareWAMessageMedia({ sticker: params.webp }, { upload }),
    baileys.prepareWAMessageMedia({ audio: params.opus, mimetype: 'audio/ogg; codecs=opus', seconds: params.seconds }, { upload }),
  ]);

  ensureSoundStickerPatch(baileys.proto.Message);

  const { width, height, animated } = webpInfo(params.webp);
  const inner = sticker['stickerMessage'] as Record<string, unknown>;
  inner['width']        = width;
  inner['height']       = height;
  inner['isAnimated']   = animated;
  inner['audioMessage'] = pick(audio['audioMessage'], AUDIO_KEYS);

  const quoted = params.quoted;
  if (quoted?.key?.id != null) {
    inner['contextInfo'] = {
      stanzaId:      quoted.key.id,
      participant:   quoted.key.participant ?? quoted.key.remoteJid ?? undefined,
      quotedMessage: quoted.message,
    };
  }

  // `Object.create(sticker)`: o encode só grava propriedades PRÓPRIAS, então o
  // `stickerMessage` herdado não vai para o topo do wire (só `audioStickerMessage`
  // e `messageContextInfo`). Já o `relayMessage` lê por acesso normal, enxerga o
  // `stickerMessage` pela cadeia de protótipos e marca o envelope como sticker.
  return Object.assign(Object.create(sticker as object) as object, {
    audioStickerMessage: { message: sticker },
    messageContextInfo:  { messageSecret: randomBytes(32) },
  });
}

/** Sobe os arquivos e envia o sound sticker. */
export async function sendSoundSticker(
  baileys: SoundStickerModule,
  sock:    SoundStickerSocket,
  chatId:  string,
  params:  SoundStickerParams,
): Promise<string> {
  const message = await buildSoundSticker(baileys, sock, params);
  return sock.relayMessage(chatId, message, {});
}
