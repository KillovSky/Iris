// Criação de stickers do WhatsApp a partir de imagem, GIF, vídeo, link ou de outro sticker.
//
//   !sticker                       figurinha padrão (cabe inteira, fundo transparente)
//   !sticker -crop | -full         recorta para preencher | estica
//   !sticker -circle | -rounded    máscara circular | cantos arredondados
//   !sticker -gray | -flip         tons de cinza | espelha
//   !sticker -text <legenda>       legenda no estilo meme
//   !sticker -speed 2 | -reverse   velocidade e sentido (só animados)
//   !sticker -custom Pacote|Autor  nome do pacote e do autor
//   !sticker -emoji 😀🔥            emojis associados
//   !sticker -saudio [segundos]    sound sticker: usa o áudio do vídeo, ou o áudio citado
//   !sticker info                  mostra pacote, autor e emojis do sticker citado
//   !rename Pacote|Autor           troca os metadados de um sticker citado

import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue }                        from '../../../utils/dialogue.js';
import { parseFlags }                         from '../../../utils/flag-parser.js';
import { resolveAudioBuffer, resolveMediaBuffer, type ResolvedBuffer } from '../../../utils/media-buffer.js';
import {
  buildSticker, detectKind, extractOpus, readStickerMeta, setStickerMeta,
  type StickerShape,
} from '../../../utils/sticker-engine.js';
import { orElse } from '../../../utils/or-else.js';

const VALUE_FLAGS = ['-text', '-custom', '-speed', '-emoji', '-saudio'];
const ALIASES: Readonly<Record<string, string>> = {
  '-gray': '-grayscale', '-cinza': '-grayscale',
  '-mirror': '-flip', '-espelhar': '-flip',
  '-legenda': '-text', '-caption': '-text', '-texto': '-text',
  '-reverso': '-reverse',
  '-rename': '-custom', '-meta': '-custom', '-pack': '-custom',
  '-emojis': '-emoji',
  '-audio': '-saudio', '-som': '-saudio',
  '-round': '-rounded', '-redondo': '-rounded',
  '-circulo': '-circle', '-círculo': '-circle',
  '-cortar': '-crop',
};
const SHAPES: readonly StickerShape[] = ['circle', 'rounded', 'crop', 'full'];

const MAX_SOUND_SECONDS = 5;

function shapeOf(flags: ReadonlySet<string>): StickerShape {
  return SHAPES.find((s) => flags.has(`-${s}`)) ?? 'default';
}

function splitEmojis(text: string): string[] {
  const segmenter = new Intl.Segmenter('pt', { granularity: 'grapheme' });
  return [...segmenter.segment(text)].map((s) => s.segment).filter((s) => /\p{Extended_Pictographic}/u.test(s)).slice(0, 8);
}

async function findVisual(ctx: CommandContext): Promise<ResolvedBuffer | null> {
  for (const kind of ['video', 'image', 'sticker'] as const) {
    const found = await resolveMediaBuffer(ctx, kind, false);
    if (found != null) return found;
  }
  return resolveMediaBuffer(ctx, 'any', true);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger, indexer, sender } = ctx;
  const command = message.command ?? '';
  const reply = async (key: string, vars?: Record<string, string>): Promise<void> => {
    await session.reply(message, await getDialogue(sql, i18n, 'sticker', key, `command.sticker.${key}`, vars));
  };

  const { flags, values, rest } = parseFlags(args, VALUE_FLAGS, ALIASES);
  const isRename = ['rename', 'renomear'].includes(command);

  if (flags.has('--help') || flags.has('-h') || rest[0] === 'help' || rest[0] === 'ajuda') {
    await reply('help');
    return;
  }

  // `!sticker info`: metadados de um sticker citado
  if (rest[0] === 'info' || flags.has('-info')) {
    const target = await resolveMediaBuffer(ctx, 'sticker', false);
    const meta   = target != null ? await readStickerMeta(target.buffer) : null;
    if (target == null || meta == null) { await reply('info_none'); return; }
    await reply('info', {
      pack:     meta.pack !== '' ? meta.pack : '-',
      author:   meta.author !== '' ? meta.author : '-',
      emojis:   orElse((meta.emojis ?? []).join(' '), '-'),
      animated: meta.animated ? i18n.t('command.sticker.yes') : i18n.t('command.sticker.no'),
    });
    return;
  }

  const configured = indexer.serviceOrNull<{ get(key: string): unknown }>('iris/config')?.get('botName');
  const defaults = {
    pack:   typeof configured === 'string' && configured !== '' ? configured : 'Íris',
    author: sender.name !== '' ? sender.name : 'Íris',
  };
  const [customPack = '', customAuthor = ''] = (values.get('-custom') ?? '').split('|').map((s) => s.trim());
  const meta = {
    pack:   customPack !== '' ? customPack : defaults.pack,
    author: customAuthor !== '' ? customAuthor : defaults.author,
    emojis: splitEmojis(values.get('-emoji') ?? ''),
  };

  const wantsSound = values.has('-saudio');
  const visual = await findVisual(ctx);
  if (visual == null || visual.kind === 'audio') {
    await reply('no_media');
    return;
  }

  await session.reactWork(message, '⏳');

  try {
    const speed = Number((values.get('-speed') ?? '').replace(',', '.'));
    const transforms = shapeOf(flags) !== 'default' || flags.has('-grayscale') || flags.has('-flip') || flags.has('-reverse')
      || values.has('-text') || (Number.isFinite(speed) && speed > 0 && speed !== 1);

    const isWebp = detectKind(visual.buffer) === 'animated-webp' || (visual.mimetype === 'image/webp' && visual.kind === 'sticker');
    let webp: Buffer;
    if (isWebp && !transforms) {
      webp = await setStickerMeta(visual.buffer, meta);
    } else {
      webp = (await buildSticker(visual.buffer, {
        ...meta,
        shape:     shapeOf(flags),
        grayscale: flags.has('-grayscale'),
        flip:      flags.has('-flip'),
        reverse:   flags.has('-reverse'),
        ...(values.has('-text') ? { text: values.get('-text') ?? '' } : {}),
        ...(Number.isFinite(speed) && speed > 0 ? { speed } : {}),
      })).buffer;
    }

    if (wantsSound && !isRename) {
      const limit = Math.min(MAX_SOUND_SECONDS, Math.max(1, Math.round(orElse(Number(values.get('-saudio')), MAX_SOUND_SECONDS))));
      const separate = visual.kind === 'video' ? null : await resolveAudioBuffer(ctx);
      const source   = separate?.buffer ?? (visual.kind === 'video' ? visual.buffer : null);
      const audio    = source != null ? await extractOpus(source, limit) : null;

      if (audio == null) {
        await reply('no_audio');
      } else {
        try {
          await session.sendSoundSticker(message.chat.id, { webp, opus: audio.opus, seconds: audio.seconds }, message);
          await session.reactWork(message, '✅');
          logger.info('Sound sticker enviado', { bytes: webp.length, seconds: audio.seconds });
          return;
        } catch (err) {
          logger.warn('Sound sticker falhou, enviando sticker comum', { err: String(err) });
          await reply('sound_fallback');
        }
      }
    }

    await session.sendMedia(message.chat.id, webp, { asSticker: true, quotedMessage: message });
    await session.reactWork(message, '✅');
    logger.info('Sticker criado', { bytes: webp.length });
  } catch (err) {
    await session.reactWork(message, '❌');
    logger.error('Sticker: falha ao criar', { err: String(err) });
    await reply('error');
  }
}

export const meta = {
  name:          'sticker',
  aliases:       ['s', 'sticker', 'stiker', 'figurinha', 'fig', 'rename'],
  description:   'Cria stickers (inclusive com áudio) a partir de imagem, GIF, vídeo ou link.',
  requiredLevel: 'user' as const,
  usage:         '!sticker [-crop|-full|-circle|-rounded] [-text legenda] [-saudio] [-custom Pacote|Autor]',
  category:      'media',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
