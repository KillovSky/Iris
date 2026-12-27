// Mistura dois emojis usando o Emoji Kitchen, do Google, e envia o resultado como sticker.
//
//   !emojimix 😀 🔥          mistura os dois (também vale 😀🔥 ou 😀+🔥)
//   !emojimix 🐱             mistura com um emoji aleatório que combine
//   !emojimix                mistura aleatória
//   !emojimix 🐱 -lista      mostra com quais emojis o 🐱 combina
//   !emojimix 😀 🔥 🥶        três ou mais: envia todas as combinações
//   -img | -url              envia como imagem | só o link
//   -circle -rounded -text   mesmas opções do !sticker

import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue }                        from '../../../utils/dialogue.js';
import { parseFlags }                         from '../../../utils/flag-parser.js';
import { resolveQuotedText }                  from '../../../utils/quoted-resolver.js';
import { buildSticker, type StickerShape }    from '../../../utils/sticker-engine.js';
import {
  extractEmojis, fetchMix, findPair, fromKey, mixUrl, partnersOf, randomPair, stats,
  type KitchenPair,
} from './kitchen.js';
import { randomFloat } from '../../../utils/numbers.js';

const MAX_COMBINATIONS = 6;
const MAX_LISTED       = 40;
const RANDOM_WORDS     = new Set(['random', 'aleatorio', 'aleatório', 'sorte', 'surpresa']);
const ALIASES: Readonly<Record<string, string>> = {
  '-list': '-lista', '-todos': '-lista',
  '-imagem': '-img', '-image': '-img', '-link': '-url',
  '-round': '-rounded', '-redondo': '-rounded', '-circulo': '-circle', '-círculo': '-circle',
  '-legenda': '-text', '-texto': '-text', '-rename': '-custom',
};

function pick<T>(items: readonly T[]): T | undefined {
  return items[Math.floor(randomFloat() * items.length)];
}

function combinations(emojis: readonly string[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < emojis.length; i++) {
    for (let j = i + 1; j < emojis.length; j++) out.push([emojis[i] ?? '', emojis[j] ?? '']);
  }
  return out.slice(0, MAX_COMBINATIONS);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger, sender, indexer } = ctx;
  const chatId = message.chat.id;
  const reply = async (key: string, vars: Record<string, string> = {}): Promise<void> => {
    await session.reply(message, await getDialogue(sql, i18n, 'emojimix', key, `command.emojimix.${key}`, vars));
  };

  const { flags, values, rest } = parseFlags(args, ['-text', '-custom'], ALIASES);
  if (flags.has('--help') || flags.has('-h') || rest[0] === 'help' || rest[0] === 'ajuda') {
    const { emojis, pairs } = stats();
    await reply('help', { emojis: String(emojis), pairs: String(pairs) });
    return;
  }

  const text     = rest.join(' ');
  const typed    = extractEmojis(text);
  const emojis   = typed.length > 0 ? typed : extractEmojis(resolveQuotedText(ctx)?.text ?? '');
  const wantsRandom = typed.length === 0 && (rest.length === 0 || rest.some((w) => RANDOM_WORDS.has(w.toLowerCase())));

  // Lista os parceiros de um emoji
  if (flags.has('-lista')) {
    const [target] = emojis;
    if (target == null) { await reply('need_emoji'); return; }
    const partners = partnersOf(target);
    if (partners.length === 0) { await reply('no_partners', { emoji: target }); return; }
    await reply('partners', {
      emoji: target, total: String(partners.length),
      list:  partners.slice(0, MAX_LISTED).join(' '),
    });
    return;
  }

  // Monta a lista de pares a enviar
  const pairs: { pair: KitchenPair; a: string; b: string }[] = [];
  const misses: [string, string][] = [];

  if (emojis.length >= 3) {
    for (const [a, b] of combinations(emojis)) {
      const pair = findPair(a, b);
      if (pair != null) pairs.push({ pair, a, b }); else misses.push([a, b]);
    }
  } else if (emojis.length === 2) {
    const [a = '', b = ''] = emojis;
    const pair = findPair(a, b);
    if (pair != null) pairs.push({ pair, a, b }); else misses.push([a, b]);
  } else if (emojis.length === 1) {
    const [a = ''] = emojis;
    const partner = pick(partnersOf(a));
    const pair    = partner != null ? findPair(a, partner) : null;
    if (pair != null && partner != null) pairs.push({ pair, a, b: partner });
    else { await reply('no_partners', { emoji: a }); return; }
  } else if (wantsRandom) {
    const pair = randomPair();
    pairs.push({ pair, a: fromKey(pair.left), b: fromKey(pair.right) });
  } else {
    await reply('need_emoji');
    return;
  }

  if (pairs.length === 0) {
    const [a = '', b = ''] = misses[0] ?? [];
    const alternatives = partnersOf(a).slice(0, 8).join(' ');
    await reply(alternatives !== '' ? 'not_found_hint' : 'not_found', { a, b, list: alternatives });
    return;
  }

  if (flags.has('-url')) {
    await session.reply(message, pairs.map(({ pair, a, b }) => `${a} + ${b}\n${mixUrl(pair)}`).join('\n\n'));
    return;
  }

  await session.reactWork(message, '⏳');

  const shape  = (['circle', 'rounded', 'crop', 'full'] as const).find((s) => flags.has(`-${s}`)) as StickerShape | undefined;
  const config = indexer.serviceOrNull<{ get(key: string): unknown }>('iris/config')?.get('botName');
  const [customPack = '', customAuthor = ''] = (values.get('-custom') ?? '').split('|').map((s) => s.trim());
  const meta = {
    pack:   customPack !== '' ? customPack : (typeof config === 'string' && config !== '' ? config : 'Íris'),
    author: customAuthor !== '' ? customAuthor : (sender.name !== '' ? sender.name : 'Íris'),
  };

  let sentCount = 0;
  for (const { pair, a, b } of pairs) {
    try {
      const png = await fetchMix(pair);
      if (flags.has('-img')) {
        await session.sendMedia(chatId, png, { caption: `${a} + ${b}`, quotedMessage: message });
      } else {
        if (wantsRandom || emojis.length === 1) await session.reply(message, `${a} + ${b}`);
        const sticker = await buildSticker(png, {
          ...meta, emojis: [a, b], shape: shape ?? 'full',
          ...(values.has('-text') ? { text: values.get('-text') ?? '' } : {}),
        });
        await session.sendMedia(chatId, sticker.buffer, { asSticker: true, quotedMessage: message });
      }
      sentCount++;
    } catch (err) {
      logger.warn('emojimix: falha ao obter a imagem', { err: String(err), url: mixUrl(pair) });
    }
  }

  if (sentCount === 0) {
    await session.reactWork(message, '❌');
    await reply('fetch_failed', { url: mixUrl(pairs[0]!.pair) });
    return;
  }
  await session.reactWork(message, '✅');
  if (misses.length > 0) await reply('some_missing', { list: misses.map(([a, b]) => `${a}+${b}`).join(' ') });
}

export const meta = {
  name:          'emojimix',
  aliases:       ['emojimix', 'misturar', 'emojikitchen', 'kitchen', 'fusao', 'fusão'],
  description:   'Mistura dois emojis com o Emoji Kitchen e envia como sticker.',
  requiredLevel: 'user' as const,
  usage:         '!emojimix 😀 🔥 | !emojimix 🐱 | !emojimix -lista 🐱',
  category:      'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
