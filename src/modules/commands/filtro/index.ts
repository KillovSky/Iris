// Efeitos criativos em imagens, stickers, GIFs e vídeos (primeiro quadro).
//
//   !filtro lista                 mostra os efeitos
//   !filtro glitch                aplica o efeito na mídia respondida
//   !filtro neon -cor #ff00aa     cor do efeito (neon, duotone, ascii)
//   !filtro mirror -lado direita  lado espelhado (esquerda, direita, cima, baixo)
//   !filtro vhs -n 9              intensidade de 1 a 10 (padrão 5)
//   -s                            devolve como sticker
//   !filtro                       efeito aleatório

import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue }                        from '../../../utils/dialogue.js';
import { parseFlags }                         from '../../../utils/flag-parser.js';
import { EFFECTS, resolveEffect }             from '../../../utils/image-effects.js';
import { parseColor }                         from '../../../utils/image-text.js';
import { resolveMediaBuffer }                 from '../../../utils/media-buffer.js';
import { buildSticker, detectKind, firstFrame } from '../../../utils/sticker-engine.js';
import { randomFloat } from '../../../utils/numbers.js';
import { orElse } from '../../../utils/or-else.js';

const ALIASES: Readonly<Record<string, string>> = {
  '-sticker': '-s', '-fig': '-s', '-color': '-cor', '-side': '-lado', '-nivel': '-n', '-nível': '-n', '-level': '-n',
};

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger, sender } = ctx;
  const reply = async (key: string, vars: Record<string, string> = {}): Promise<void> => {
    await session.reply(message, await getDialogue(sql, i18n, 'filtro', key, `command.filtro.${key}`, vars));
  };

  const { flags, values, rest } = parseFlags(args, ['-cor', '-lado', '-n'], ALIASES);
  const requested = (rest[0] ?? '').toLowerCase();

  if (['lista', 'list', 'help', 'ajuda'].includes(requested) || flags.has('--help') || flags.has('-h')) {
    const list = Object.entries(EFFECTS).map(([name, effect]) => `• *${name}*: ${effect.description}`).join('\n');
    await reply('help', { list });
    return;
  }

  const names = Object.keys(EFFECTS);
  const name  = requested === '' || requested === 'aleatorio' || requested === 'random'
    ? names[Math.floor(randomFloat() * names.length)]
    : resolveEffect(requested);
  if (name == null) { await reply('unknown', { name: requested }); return; }

  const media = await resolveMediaBuffer(ctx, 'any', true);
  if (media == null || media.kind === 'audio') { await reply('no_media'); return; }

  const intensity = Math.min(10, Math.max(1, Math.round(orElse(Number(values.get('-n')), 5))));
  const color = values.has('-cor') ? parseColor(values.get('-cor'), '') : '';

  await session.reactWork(message, '⏳');
  try {
    const kind   = detectKind(media.buffer);
    const source = kind === 'video' ? await firstFrame(media.buffer) : media.buffer;
    const effect = EFFECTS[name];
    if (effect == null) throw new Error(`efeito ausente: ${name}`);
    const out = await effect.run(source, {
      intensity,
      ...(color !== '' ? { color } : {}),
      ...(values.has('-lado') ? { side: (values.get('-lado') ?? '').toLowerCase() } : {}),
    });

    if (flags.has('-s')) {
      const sticker = await buildSticker(out, { pack: 'Íris', author: sender.name !== '' ? sender.name : 'Íris' });
      await session.sendMedia(message.chat.id, sticker.buffer, { asSticker: true, quotedMessage: message });
    } else {
      await session.sendMedia(message.chat.id, out, { mimetype: 'image/png', caption: `✨ ${name}`, quotedMessage: message });
    }
    await session.reactWork(message, '✅');
  } catch (err) {
    logger.error('Filtro: falha ao aplicar', { err: String(err), effect: name });
    await session.reactWork(message, '❌');
    await reply('error');
  }
}

export const meta = {
  name:          'filtro',
  aliases:       ['filtro', 'filtros', 'filter', 'fx', 'efeitofoto'],
  description:   'Aplica efeitos criativos (glitch, ascii, neon, vhs, polaroid...) em imagens.',
  requiredLevel: 'user' as const,
  usage:         '!filtro <efeito> [-cor #hex] [-n 1-10] [-s]',
  category:      'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
