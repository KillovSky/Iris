// Gerador de memes via canvafy, canvacord, canvas manual e pet-pet-gif.
import { createRequire }                      from 'node:module';
import type { CommandModule, CommandContext } from '../contracts.js';
import { buildManualMeme, CANVAS_MANUAL_MEMES } from './canvas.service.js';
import { fetchBuffer, renderLibMeme, resolveLibMeme } from './lib-memes.js';
import { resolveImageSources, isUrl }           from '../../../utils/media.js';
import { getDialogue }                          from '../../../utils/dialogue.js';
import { buildSticker }                         from '../../../utils/sticker-engine.js';
import { randomFloat } from '../../../utils/numbers.js';
import { orElse } from '../../../utils/or-else.js';

interface CanvafyLib {
  Instagram: new () => {
    setAvatar(u: Buffer): unknown;
    setPostImage(u: Buffer): unknown;
    setStory(v: boolean): unknown;
    setUser(o: { username: string }): unknown;
    setLike(o: { count: number; likeText: string }): unknown;
    setTheme(t: string): unknown;
    setVerified(v: boolean): unknown;
    setLiked(v: boolean): unknown;
    setSaved(v: boolean): unknown;
    build(): Promise<Buffer>;
  };
  Ship: new () => {
    setAvatars(a: Buffer, b: Buffer): unknown;
    setCustomNumber(n: number): unknown;
    build(): Promise<Buffer>;
  };
  Tweet: new () => {
    setAvatar(u: Buffer): unknown;
    setComment(c: string): unknown;
    setUser(o: { displayName: string; username: string }): unknown;
    setTheme(t: string): unknown;
    setVerified(v: boolean): unknown;
    build(): Promise<Buffer>;
  };
}

interface PetPetLib {
  default?: (u: string) => Promise<Buffer>;
  (u: string): Promise<Buffer>;
}

const requireCjs = createRequire(import.meta.url);

const STICKER_FLAGS = new Set(['-s', '--s', '-sticker', '--sticker', '-fig', '--fig']);

/** O canvafy é CommonJS: o `import()` não expõe `Tweet`, `Ship` e `Instagram` como exports nomeados. */
function loadCanvafy(): CanvafyLib | null {
  try { return requireCjs('canvafy') as CanvafyLib; }
  catch { return null; }
}

async function tryImport<T>(pkg: string): Promise<T | null> {
  try { return (await import(pkg)) as T; }
  catch { return null; }
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger, indexer, sender } = ctx;

  const rawMeme   = (message.command ?? args[0] ?? '').toLowerCase().replace(/^-+/, '');
  const given     = message.command != null ? args : args.slice(1);
  const asSticker = given.some((a) => STICKER_FLAGS.has(a.toLowerCase()));
  const bodyArgs  = given.filter((a) => !STICKER_FLAGS.has(a.toLowerCase()));
  const bodyRest = bodyArgs.join(' ');

  if (rawMeme === '' || rawMeme === 'help' || rawMeme === 'meme') {
    await session.reply(message, await getDialogue(sql, i18n, 'meme', 'help', 'meme.help'));
    return;
  }

  await session.reactWork(message, '⏳');

  const extraUrls = bodyArgs.filter(isUrl);
  const imgs      = await resolveImageSources(ctx, { extraUrls, profilePics: true });
  const u         = (i: number): string => imgs.getUrl(i);
  const hasFlag   = (f: string): boolean => bodyRest.includes(f);
  const caption   = await getDialogue(sql, i18n, 'meme', 'caption', 'meme.caption');
  const errMsg    = await getDialogue(sql, i18n, 'meme', 'error', 'meme.error');

  async function send(buf: Buffer, gif = false): Promise<void> {
    if (asSticker) {
      try {
        const configured = indexer.serviceOrNull<{ get(key: string): unknown }>('iris/config')?.get('botName');
        const sticker = await buildSticker(buf, {
          pack:   typeof configured === 'string' && configured !== '' ? configured : 'Íris',
          author: sender.name !== '' ? sender.name : 'Íris',
        });
        await session.sendMedia(message.chat.id, sticker.buffer, { asSticker: true, quotedMessage: message });
        await session.reactWork(message, '✅');
        return;
      } catch (err) {
        logger.warn('meme: não foi possível virar sticker, enviando como imagem', { err: String(err) });
      }
    }
    await session.sendMedia(message.chat.id, buf, {
      mimetype:     gif ? 'image/gif' : undefined,
      caption,
      quotedMessage: message,
    });
    await session.reactWork(message, '✅');
  }

  async function libMissing(lib: string): Promise<void> {
    await session.reactWork(message, '❌');
    await session.reply(message, await getDialogue(sql, i18n, 'meme', 'lib_missing', 'meme.lib_missing', { lib }));
  }

  async function onError(scope: string, err: unknown): Promise<void> {
    logger.warn(`meme:${scope}`, { err: String(err) });
    await session.reactWork(message, '❌');
    await session.reply(message, errMsg);
  }

  // memes de biblioteca (canvafy, canvacord e filtros do sharp)
  if (resolveLibMeme(rawMeme) != null) {
    try {
      const flags = new Set(bodyArgs.filter((a) => a.startsWith('--')));
      const text  = bodyArgs.filter((a) => !a.startsWith('--') && !isUrl(a)).join(' ');
      const result = await renderLibMeme(rawMeme, [u(0), u(1), u(2)], { text, flags });
      await send(result.buffer, result.gif);
    } catch (e) { await onError(`lib:${rawMeme}`, e); }
    return;
  }

  // canvafy instapost
  if (rawMeme === 'instapost') {
    const lib = loadCanvafy();
    if (lib == null) { await libMissing('canvafy'); return; }
    try {
      const parts = bodyRest.replace(/--\w+/g, '').split('|').map((s) => s.trim());
      const img   = new lib.Instagram();
      img.setAvatar(await fetchBuffer(u(0)));
      img.setPostImage(await fetchBuffer(orElse(u(1), u(0))));
      img.setStory(hasFlag('--story'));
      img.setUser({ username: message.sender.displayName ?? 'User' });
      img.setLike({ count: Number(parts[0] ?? 0), likeText: parts[1] ?? 'Likes' });
      img.setTheme(hasFlag('--dark') ? 'dark' : 'light');
      img.setVerified(hasFlag('--verified'));
      img.setLiked(hasFlag('--liked'));
      img.setSaved(hasFlag('--saved'));
      await send(await img.build());
    } catch (e) { await onError('instapost', e); }
    return;
  }

  // canvafy ship
  if (rawMeme === 'shipimg') {
    const lib = loadCanvafy();
    if (lib == null) { await libMissing('canvafy'); return; }
    try {
      const img = new lib.Ship();
      img.setAvatars(await fetchBuffer(u(0)), await fetchBuffer(orElse(u(1), u(0))));
      img.setCustomNumber(Math.floor(randomFloat() * 101));
      await send(await img.build());
    } catch (e) { await onError('shipimg', e); }
    return;
  }

  // canvafy tweet
  if (rawMeme === 'tweet') {
    const lib = loadCanvafy();
    if (lib == null) { await libMissing('canvafy'); return; }
    try {
      const parts = bodyRest.replace(/--\w+/g, '').split('|').map((s) => s.trim());
      const img   = new lib.Tweet();
      img.setAvatar(await fetchBuffer(u(0)));
      img.setComment(parts[0] ?? 'Say something!');
      img.setUser({ displayName: parts[1] ?? 'User', username: parts[2] ?? 'user' });
      img.setTheme(hasFlag('--dark') ? 'dark' : hasFlag('--light') ? 'light' : 'dim');
      img.setVerified(hasFlag('--verified'));
      await send(await img.build());
    } catch (e) { await onError('tweet', e); }
    return;
  }

  // canvas manual
  if (CANVAS_MANUAL_MEMES.has(rawMeme)) {
    const buf = await buildManualMeme([u(0), u(1), u(2)], rawMeme);
    if (buf == null) { await libMissing('@napi-rs/canvas'); return; }
    await send(buf);
    return;
  }

  // petpet
  if (rawMeme === 'petpet') {
    const lib = await tryImport<PetPetLib>('@someaspy/pet-pet-gif');
    if (lib == null) { await libMissing('pet-pet-gif'); return; }
    try {
      await send(await (lib.default ?? lib)(u(0)), true);
    } catch (e) { await onError('petpet', e); }
    return;
  }

  await session.reactWork(message, '❌');
  await session.reply(message, await getDialogue(sql, i18n, 'meme', 'unknown', 'meme.unknown', { name: rawMeme }));
}

export const meta = {
  name:          'meme',
  aliases:       [
    'meme', 'tweet', 'instapost', 'shipimg', 'petpet',
    'gay', 'kiss', 'batslap', 'beautiful', 'invert', 'affect', 'darkness', 'deleted',
    'triggered', 'jail', 'wanted', 'wasted', 'rip', 'trash', 'colorfy',
    'rainbow', 'sepia', 'blur', 'pixelate', 'sharpen', 'burn', 'circle',
    'fuse', 'spank', 'slap', 'facepalm', 'bed', 'distracted', 'hitler', 'shit',
    'jooj', 'ojjo', 'drake', 'wolverine', 'bolsonero', 'morrepraga',
    'bandeira', 'spongebob', 'briggs',
  ],
  description:   'Gerador de memes com canvas, canvafy, canvacord e mais.',
  category:      'fun',
  requiredLevel: 'user' as const,
  usage:         '!<meme> [url1] [url2] [texto] [-s]',
} as const;

export const module: CommandModule = { handler, meta };
export default module;
