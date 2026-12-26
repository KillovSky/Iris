// Text-To-Picture: sticker (ou imagem) de texto, com fundo transparente por padrão.
//
//   !ttp <texto>                       sticker, fundo transparente
//   (responda a uma mensagem com !ttp para usar o texto dela)
//   !ttp -image <texto>                PNG em vez de sticker
//   !ttp -color azul <texto>           cor do texto (nome ou #rrggbb)
//   !ttp -stroke #000 <texto>          cor do contorno (ou `none`)
//   !ttp -bg #222 <texto>              cor de fundo (ou `transparent`)
//   !ttp -size 8-160 <texto>           tamanho da fonte; sem isso o texto se ajusta ao quadro
//   !ttp -family <nome> <texto>        fonte
//   !ttp -bold <texto>                 negrito
//   !ttp -rotate -15 <texto>           inclina o texto (-45 a 45 graus)
//   !ttp -anim rainbow|blink|pulse|shake <texto>   sticker animado
//   !attp <texto>                      o mesmo que -anim rainbow

import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue }                        from '../../../utils/dialogue.js';
import { escapeXml, parseColor }              from '../../../utils/image-text.js';
import { extractText }                        from '../../../utils/smart-input.js';
import { framesToSticker, setStickerMeta }    from '../../../utils/sticker-engine.js';

type Animation = 'rainbow' | 'blink' | 'pulse' | 'shake';

interface TtpOpts {
  text:        string;
  bgColor:     string;   // 'transparent' ou #rrggbb
  textColor:   string;
  strokeColor: string;   // 'none' ou #rrggbb
  fontFamily:  string;
  fontSize:    number | null;
  bold:        boolean;
  asImage:     boolean;
  rotate:      number;
  anim:        Animation | null;
}

interface Frame {
  readonly color:   string;
  readonly scale:   number;
  readonly dx:      number;
  readonly opacity: number;
}

const SIZE         = 512;
const MIN_SIZE     = 8;
const MAX_SIZE     = 160;
const MAX_CHARS    = 200;
const ANIM_FPS     = 10;

const RAINBOW = [
  '#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#00C7BE',
  '#30B0C7', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55',
];

const ANIM_ALIASES: Readonly<Record<string, Animation>> = {
  rainbow: 'rainbow', arcoiris: 'rainbow', 'arco-iris': 'rainbow', 'arco-íris': 'rainbow',
  blink: 'blink', piscar: 'blink', pisca: 'blink',
  pulse: 'pulse', pulsar: 'pulse', pulso: 'pulse',
  shake: 'shake', tremer: 'shake', treme: 'shake',
};

function wrapWords(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = `${cur} ${word}`.trim();
    if (candidate.length > maxChars && cur !== '') { lines.push(cur); cur = word; }
    else cur = candidate;
  }
  if (cur !== '') lines.push(cur);
  return lines.length > 0 ? lines : [''];
}

/** Maior tamanho de fonte em que o texto cabe no quadro, com as linhas já quebradas. */
function fit(text: string, fixed: number | null, bold: boolean): { size: number; lines: string[] } {
  const usable = SIZE - 48;
  const glyph  = bold ? 0.62 : 0.56;
  if (fixed != null) return { size: fixed, lines: wrapWords(text, Math.max(4, Math.floor(usable / (fixed * glyph)))) };
  for (let size = 120; size >= 20; size -= 4) {
    const lines = wrapWords(text, Math.max(4, Math.floor(usable / (size * glyph))));
    const widest = Math.max(...lines.map((l) => l.length));
    if (lines.length * size * 1.2 <= usable && widest * size * glyph <= usable) return { size, lines };
  }
  return { size: 20, lines: wrapWords(text, Math.floor(usable / (20 * glyph))) };
}

/** Desenha um quadro. */
function buildSvg(o: TtpOpts, layout: { size: number; lines: string[] }, frame: Frame): Buffer {
  const size   = layout.size * frame.scale;
  const lineH  = size * 1.2;
  const total  = layout.lines.length * lineH;
  const startY = (SIZE - total) / 2 + size * 0.85;
  const cx     = SIZE / 2 + frame.dx;

  const bg = o.bgColor === 'transparent' ? '' : `<rect width="${String(SIZE)}" height="${String(SIZE)}" fill="${o.bgColor}"/>`;
  const stroke = o.strokeColor === 'none'
    ? ''
    : ` stroke="${o.strokeColor}" stroke-width="${String(Math.max(1, Math.round(size / 24)))}" paint-order="stroke" stroke-linejoin="round"`;

  const texts = layout.lines.map((line, i) =>
    `<text x="${cx.toFixed(1)}" y="${(startY + i * lineH).toFixed(1)}" font-family="${escapeXml(o.fontFamily)}, DejaVu Sans, Arial, sans-serif" `
    + `font-size="${size.toFixed(1)}" font-weight="${o.bold ? '700' : '400'}" fill="${frame.color}"${stroke} text-anchor="middle">${escapeXml(line)}</text>`,
  ).join('');

  const group = `<g opacity="${String(frame.opacity)}" transform="rotate(${String(o.rotate)} ${String(SIZE / 2)} ${String(SIZE / 2)})">${texts}</g>`;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${String(SIZE)}" height="${String(SIZE)}">${bg}${group}</svg>`);
}

function framesFor(anim: Animation, color: string): Frame[] {
  const base: Frame = { color, scale: 1, dx: 0, opacity: 1 };
  switch (anim) {
    case 'rainbow': return RAINBOW.map((c) => ({ ...base, color: c }));
    case 'blink':   return [1, 1, 1, 1, 0.12, 0.12, 0.12, 0.12].map((opacity) => ({ ...base, opacity }));
    case 'pulse':   return Array.from({ length: 12 }, (_v, i) => ({ ...base, scale: 0.88 + 0.12 * Math.sin((i / 12) * Math.PI * 2) + 0.06 }));
    case 'shake':   return [-9, 9, -6, 6, -3, 3, 0, 0].map((dx) => ({ ...base, dx }));
  }
}

function parseArgs(args: readonly string[], isAttp: boolean): TtpOpts {
  const opts: TtpOpts = {
    text: '', bgColor: 'transparent', textColor: '#FFFFFF', strokeColor: '#000000',
    fontFamily: 'Arial', fontSize: null, bold: false, asImage: false, rotate: 0,
    anim: isAttp ? 'rainbow' : null,
  };
  const color = (value: string | undefined): string | null => {
    const parsed = parseColor(value, '');
    return parsed !== '' ? parsed : null;
  };
  const text: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const tok  = (args[i] ?? '').toLowerCase();
    const next = args[i + 1];
    if ((tok === '-bg' || tok === '-background' || tok === '-fundo') && next != null) {
      opts.bgColor = next.toLowerCase() === 'transparent' ? 'transparent' : (color(next) ?? opts.bgColor);
      i++;
    } else if ((tok === '-color' || tok === '-cor') && next != null && color(next) != null) {
      opts.textColor = color(next) ?? opts.textColor; i++;
    } else if ((tok === '-stroke' || tok === '-contorno') && next != null) {
      opts.strokeColor = next.toLowerCase() === 'none' ? 'none' : (color(next) ?? opts.strokeColor); i++;
    } else if ((tok === '-family' || tok === '-font' || tok === '-fonte') && next != null && color(next) == null) {
      opts.fontFamily = next.replace(/[<>"]/g, ''); i++;
    } else if ((tok === '-size' || tok === '-tamanho') && next != null && /^\d+$/.test(next)) {
      opts.fontSize = Math.min(MAX_SIZE, Math.max(MIN_SIZE, parseInt(next, 10))); i++;
    } else if ((tok === '-rotate' || tok === '-girar' || tok === '-angulo') && next != null && /^-?\d+$/.test(next)) {
      opts.rotate = Math.min(45, Math.max(-45, parseInt(next, 10))); i++;
    } else if ((tok === '-anim' || tok === '-animar' || tok === '-efeito') && next != null && ANIM_ALIASES[next.toLowerCase()] != null) {
      opts.anim = ANIM_ALIASES[next.toLowerCase()] ?? null; i++;
    } else if (tok === '-bold' || tok === '-negrito') {
      opts.bold = true;
    } else if (tok === '-image' || tok === '-img' || tok === '-imagem') {
      opts.asImage = true;
    } else if (tok === '-sticker') {
      opts.asImage = false;
    } else {
      text.push(args[i] ?? '');
    }
  }
  opts.text = text.join(' ').replace(/\s+/g, ' ').trim();
  return opts;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger } = ctx;
  const isAttp = (message.command ?? '').toLowerCase() === 'attp';

  if (ctx.argl.includes('--help') || (ctx.argl.includes('help') && args.length === 1)) {
    await session.reply(message, i18n.t('command.ttp.help'));
    return;
  }

  const opts = parseArgs(args, isAttp);
  if (opts.text === '') opts.text = extractText({ ...ctx, args: [] }, 0).text.replace(/\s+/g, ' ').trim();

  if (opts.text === '') {
    await session.reply(message, await getDialogue(sql, i18n, 'ttp', 'no_text', 'command.ttp.no_text'));
    return;
  }
  if (opts.text.length > MAX_CHARS) {
    await session.reply(message, i18n.t('command.ttp.too_long', { max: String(MAX_CHARS) }));
    return;
  }

  await session.reactWork(message, '⏳');

  try {
    const { default: sharp } = await import('sharp');
    const layout = fit(opts.text, opts.fontSize, opts.bold);
    const render = (frame: Frame): Promise<Buffer> => sharp(buildSvg(opts, layout, frame)).png().toBuffer();
    const still: Frame = { color: opts.textColor, scale: 1, dx: 0, opacity: 1 };
    const meta = { pack: 'Íris TTP', author: 'Íris' };

    if (opts.anim != null && !opts.asImage) {
      const frames = await Promise.all(framesFor(opts.anim, opts.textColor).map(render));
      const webp   = await framesToSticker(frames, { ...meta, fps: ANIM_FPS });
      await session.sendMedia(message.chat.id, webp, { asSticker: true, quotedMessage: message });
    } else if (opts.asImage) {
      await session.sendMedia(message.chat.id, await render(still), { mimetype: 'image/png', quotedMessage: message });
    } else {
      const webp = await sharp(buildSvg(opts, layout, still)).webp({ quality: 90 }).toBuffer();
      await session.sendMedia(message.chat.id, await setStickerMeta(webp, meta), { asSticker: true, quotedMessage: message });
    }

    await session.reactWork(message, '✅');
    logger.info('TTP OK', { uid: message.sender.id, len: opts.text.length, anim: opts.anim ?? 'none' });
  } catch (err) {
    await session.reactWork(message, '❌');
    logger.error('TTP falha', { err: String(err) });
    await session.reply(message, await getDialogue(sql, i18n, 'ttp', 'error', 'command.ttp.error'));
  }
}

export const meta = {
  name:          'ttp',
  aliases:       ['ttp', 'attp', 'text2pic', 'texto', 'textopic'],
  description:   'Gera sticker (ou imagem) de texto, estático ou animado, com cor, fonte e contorno.',
  requiredLevel: 'user' as const,
  usage:         '!ttp <texto> [-color azul] [-stroke #HEX|none] [-bg #HEX] [-size n] [-bold] [-rotate n] [-anim rainbow|blink|pulse|shake] [-image] | !attp <texto>',
  category:      'media',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
