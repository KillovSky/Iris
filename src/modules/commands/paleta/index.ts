// Paleta de cores.
//
//   !paleta                 responda a uma imagem: cores dominantes
//   !paleta -n 8            quantidade de cores (3 a 10)
//   !paleta #ff8800         paleta harmônica a partir de uma cor
//   !paleta azul triade     harmonia: complementar, analoga, triade, tetrade, monocromatica

import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue }                        from '../../../utils/dialogue.js';
import { parseFlags }                         from '../../../utils/flag-parser.js';
import { escapeXml, parseColor }              from '../../../utils/image-text.js';
import { resolveMediaBuffer }                 from '../../../utils/media-buffer.js';
import { HARMONIES, dominantColors, harmony, hexToRgb, type Harmony, type PaletteColor } from '../../../utils/palette.js';
import { detectKind, firstFrame }             from '../../../utils/sticker-engine.js';
import { orElse } from '../../../utils/or-else.js';

const HARMONY_ALIASES: Readonly<Record<string, Harmony>> = {
  complementar: 'complementar', complementary: 'complementar', analoga: 'analoga', análoga: 'analoga', analogous: 'analoga',
  triade: 'triade', tríade: 'triade', triad: 'triade', tetrade: 'tetrade', tétrade: 'tetrade', tetrad: 'tetrade',
  monocromatica: 'monocromatica', monocromática: 'monocromatica', mono: 'monocromatica',
};

function contrastText(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#111111' : '#ffffff';
}

/** Cartão PNG com as cores lado a lado. */
export function paletteCardSvg(colors: readonly PaletteColor[], title: string): Buffer {
  const cell = 150; const height = 260; const width = Math.max(1, colors.length) * cell;
  const cells = colors.map((c, i) => {
    const fg = contrastText(c.hex);
    const share = c.share > 0 ? `<text x="${String(i * cell + cell / 2)}" y="${String(height - 56)}" text-anchor="middle" font-size="15" fill="${fg}" opacity="0.8">${(c.share * 100).toFixed(0)}%</text>` : '';
    return `<rect x="${String(i * cell)}" y="40" width="${String(cell)}" height="${String(height - 40)}" fill="${c.hex}"/>
<text x="${String(i * cell + cell / 2)}" y="${String(height - 100)}" text-anchor="middle" font-size="20" font-weight="700" fill="${fg}">${c.hex.toUpperCase()}</text>
<text x="${String(i * cell + cell / 2)}" y="${String(height - 78)}" text-anchor="middle" font-size="14" fill="${fg}" opacity="0.85">${escapeXml(c.name)}</text>${share}`;
  }).join('');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}" font-family="DejaVu Sans, Arial, sans-serif"><rect width="100%" height="100%" fill="#161616"/><text x="14" y="27" font-size="18" fill="#dddddd">${escapeXml(title)}</text>${cells}</svg>`);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger } = ctx;
  const reply = async (key: string, vars: Record<string, string> = {}): Promise<void> => {
    await session.reply(message, await getDialogue(sql, i18n, 'paleta', key, `command.paleta.${key}`, vars));
  };
  const { default: sharp } = await import('sharp');

  const { flags, values, rest } = parseFlags(args, ['-n'], { '-qtd': '-n', '-cores': '-n' });
  if (flags.has('--help') || flags.has('-h') || rest[0] === 'help' || rest[0] === 'ajuda') {
    await reply('help', { harmonies: Object.entries(HARMONIES).map(([k, v]) => `• ${k}: ${v}`).join('\n') });
    return;
  }

  const kindWord = rest.map((w) => HARMONY_ALIASES[w.toLowerCase()]).find((k): k is Harmony => k != null);
  const colorWord = rest.find((w) => HARMONY_ALIASES[w.toLowerCase()] == null && parseColor(w, '') !== '');

  try {
    let colors: PaletteColor[]; let title: string;
    if (colorWord != null) {
      const base = parseColor(colorWord, '#888888');
      const kind = kindWord ?? 'complementar';
      colors = harmony(base, kind);
      title = `${kind} · ${base.toUpperCase()}`;
    } else {
      const media = await resolveMediaBuffer(ctx, 'any', true);
      if (media == null || media.kind === 'audio') { await reply('no_input'); return; }
      const k = Math.min(10, Math.max(3, Math.round(orElse(Number(values.get('-n')), 6))));
      const source = detectKind(media.buffer) === 'video' ? await firstFrame(media.buffer) : media.buffer;
      const { data, info } = await sharp(source, { failOn: 'none' }).rotate().resize(96, 96, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      colors = dominantColors(data, info.channels, k);
      title = i18n.t('command.paleta.title');
    }
    if (colors.length === 0) { await reply('no_input'); return; }

    const card = await sharp(paletteCardSvg(colors, title)).png().toBuffer();
    const caption = colors.map((c) => `${c.hex.toUpperCase()}  ${c.name}${c.share > 0 ? ` (${(c.share * 100).toFixed(0)}%)` : ''}`).join('\n');
    await session.sendMedia(message.chat.id, card, { mimetype: 'image/png', caption, quotedMessage: message });
  } catch (err) {
    logger.error('Paleta: falha', { err: String(err) });
    await reply('error');
  }
}

export const meta = {
  name:          'paleta',
  aliases:       ['paleta', 'palette', 'cores', 'colors', 'harmonia'],
  description:   'Extrai as cores de uma imagem ou gera paletas harmônicas a partir de uma cor.',
  requiredLevel: 'user' as const,
  usage:         '!paleta (respondendo a uma imagem) | !paleta #ff8800 triade',
  category:      'tools',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
