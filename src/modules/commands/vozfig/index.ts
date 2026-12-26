// Figurinha falada: o texto vira um cartão e a voz do Google TTS vai junto, como sound sticker.
//
//   !vozfig <texto>            cartão colorido + voz em português
//   !vozfig -lang en <texto>   outro idioma (código ou nome)
//   !vozfig -cor azul <texto>  cor do cartão (nome ou #rrggbb)
//   (responda a uma mensagem de texto com !vozfig para usar o texto dela)

import { createRequire }                     from 'node:module';
import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue }                       from '../../../utils/dialogue.js';
import { textCardSvg, parseColor }           from '../../../utils/image-text.js';
import { extractText, resolveLanguage }      from '../../../utils/smart-input.js';
import { buildSticker, extractOpus }         from '../../../utils/sticker-engine.js';

const requireCjs  = createRequire(import.meta.url);
const MAX_CHARS   = 80;
const MAX_SECONDS = 5;

const LANG_FLAGS  = new Set(['-lang', '-idioma', '-l']);
const COLOR_FLAGS = new Set(['-cor', '-color', '-c']);

const PALETTE: readonly (readonly [string, string])[] = [
  ['#ff6a3d', '#c2185b'], ['#2d7dff', '#5b2bd6'], ['#27d34a', '#0b7a63'],
  ['#ffb300', '#e65100'], ['#9b4dff', '#4527a0'], ['#14d9e6', '#1565c0'],
];

interface GttsModule {
  create(lang: string, text: string, download: boolean, path: string): Promise<{ error: boolean; gtts: { buffer?: Buffer } }>;
}

/** Ponto de troca da síntese de voz (os testes usam um dublê, sem rede). */
export const speech = {
  async synthesize(lang: string, text: string): Promise<Buffer | null> {
    let gtts: GttsModule;
    try { gtts = requireCjs('@killovsky/gtts') as GttsModule; }
    catch { return null; }
    const res = await gtts.create(lang, text, false, '');
    return res.error || res.gtts.buffer == null ? null : Buffer.from(res.gtts.buffer);
  },
};

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (rgb: readonly number[]): string =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** Degradê a partir de uma cor: a segunda ponta é a mesma cor, mais escura. */
function gradientFrom(color: string): { from: string; to: string; text: string } {
  const rgb = hexToRgb(color);
  const luminance = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  return { from: color, to: toHex(rgb.map((v) => v * 0.55)), text: luminance > 0.7 ? '#1a1a1a' : '#ffffff' };
}

function pickPalette(text: string): { from: string; to: string; text: string } {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  const [from, to] = PALETTE[hash % PALETTE.length] ?? PALETTE[0]!;
  return { from, to, text: '#ffffff' };
}

/** Separa `-lang x` e `-cor y` (uma palavra cada) do restante, que é o texto. */
function readArgs(args: readonly string[]): { lang: string | undefined; color: string | undefined; words: string[]; help: boolean } {
  let lang: string | undefined;
  let color: string | undefined;
  let help = false;
  const words: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i] ?? '';
    const lower = token.toLowerCase();
    if (LANG_FLAGS.has(lower) && args[i + 1] != null) { lang = args[++i]; continue; }
    if (COLOR_FLAGS.has(lower) && args[i + 1] != null) { color = args[++i]; continue; }
    if (lower === '--help' || lower === '-h') { help = true; continue; }
    words.push(token);
  }
  if (words.length === 1 && ['help', 'ajuda'].includes((words[0] ?? '').toLowerCase())) help = true;
  return { lang, color, words, help };
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger, indexer, sender } = ctx;
  const reply = async (key: string, vars?: Record<string, string>): Promise<void> => {
    await session.reply(message, await getDialogue(sql, i18n, 'vozfig', key, `command.vozfig.${key}`, vars));
  };

  const parsed = readArgs(args);
  if (parsed.help) { await reply('help'); return; }

  const typed = parsed.words.join(' ').trim();
  const text  = (typed !== '' ? typed : extractText(ctx, args.length).text).replace(/\s+/g, ' ').trim();
  if (text === '') { await reply('no_text'); return; }
  if (text.length > MAX_CHARS) { await reply('too_long', { max: String(MAX_CHARS) }); return; }

  const lang = parsed.lang != null ? (resolveLanguage(parsed.lang) ?? parsed.lang.toLowerCase()) : 'pt';
  const colors = parsed.color != null && /^#[0-9a-f]{6}$/i.test(parseColor(parsed.color, ''))
    ? gradientFrom(parseColor(parsed.color, ''))
    : pickPalette(text);

  await session.reactWork(message, '⏳');

  try {
    const voice = await speech.synthesize(lang, text);
    if (voice == null) {
      await session.reactWork(message, '❌');
      await reply('tts_error');
      return;
    }
    const audio = await extractOpus(voice, MAX_SECONDS);
    if (audio == null) {
      await session.reactWork(message, '❌');
      await reply('tts_error');
      return;
    }

    const { default: sharp } = await import('sharp');
    const card = await sharp(textCardSvg(text, { from: colors.from, to: colors.to, color: colors.text })).png().toBuffer();
    const configured = indexer.serviceOrNull<{ get(key: string): unknown }>('iris/config')?.get('botName');
    const sticker = await buildSticker(card, {
      pack:   typeof configured === 'string' && configured !== '' ? configured : 'Íris',
      author: sender.name !== '' ? sender.name : 'Íris',
      shape:  'full',
    });

    try {
      await session.sendSoundSticker(message.chat.id, { webp: sticker.buffer, opus: audio.opus, seconds: audio.seconds }, message);
    } catch (err) {
      logger.warn('Vozfig: sound sticker falhou, enviando figurinha comum', { err: String(err) });
      await session.sendMedia(message.chat.id, sticker.buffer, { asSticker: true, quotedMessage: message });
      await reply('sound_fallback');
    }
    await session.reactWork(message, '✅');
  } catch (err) {
    logger.error('Vozfig: falha ao gerar', { err: String(err) });
    await session.reactWork(message, '❌');
    await reply('error');
  }
}

export const meta = {
  name:          'vozfig',
  aliases:       ['vozfig', 'figfalada', 'stickervoz', 'talksticker', 'vozsticker'],
  description:   'Figurinha com o texto escrito e a voz dele, como sound sticker.',
  requiredLevel: 'user' as const,
  usage:         '!vozfig [-lang en] [-cor azul] <texto>',
  category:      'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
