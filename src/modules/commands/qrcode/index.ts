// Gera QR Code de texto, link, número e de conteúdos especiais.
//
//   !qr https://github.com             → QR do link
//   !qr Texto qualquer                 → QR do texto
//   Responda msg + !qr                 → QR do conteúdo da mensagem
//   !qr @user                          → QR do número do usuário
//   !qr -s 600 <texto>                 → tamanho aproximado, em px
//
//   !qr wifi Rede | senha [| wep|aberta] [| oculta]
//   !qr contato Nome | telefone | email | empresa
//   !qr pix chave | valor | nome | cidade | descrição
//   !qr zap 5511999999999 | mensagem
//   !qr email endereço | assunto | texto
//   !qr tel 11999999999
import type { CommandModule, CommandContext } from '../contracts.js';
import { extractText, parseFlags } from '../../../utils/smart-input.js';
import { resolveTarget }           from '../../../utils/target.js';
import {
  mailPayload, pixPayload, qrPng, QR_MAX_CHARS, telPayload, vcardPayload, whatsappPayload, wifiPayload,
  type WifiSecurity,
} from '../../../utils/qr.js';
import { orElse } from '../../../utils/or-else.js';

type Mode = 'wifi' | 'contact' | 'pix' | 'whatsapp' | 'mail' | 'phone';

const MODES: Readonly<Record<string, Mode>> = {
  wifi: 'wifi', 'wi-fi': 'wifi',
  contato: 'contact', vcard: 'contact', contact: 'contact',
  pix: 'pix',
  zap: 'whatsapp', wa: 'whatsapp', whatsapp: 'whatsapp',
  email: 'mail', mail: 'mail',
  tel: 'phone', fone: 'phone', telefone: 'phone', phone: 'phone',
};

interface Built {
  readonly payload: string;
  readonly caption: string;
  /** Texto extra enviado depois da imagem (ex.: Pix copia e cola). */
  readonly extra?:  string;
}

const SIZE_FLAGS = new Set(['-s', '-size', '-tamanho']);

/** Tira `-s 600` (e apelidos) dos argumentos, sem tratar o resto como flag. */
function splitSize(args: readonly string[]): { size: number; words: string[] } {
  const words: string[] = [];
  let size = 400;
  for (let i = 0; i < args.length; i++) {
    const token = (args[i] ?? '').toLowerCase();
    if (SIZE_FLAGS.has(token) && /^\d+$/.test(args[i + 1] ?? '')) { size = Number(args[++i]); continue; }
    words.push(args[i] ?? '');
  }
  return { size: Math.min(1000, Math.max(100, size)), words };
}

const fields = (text: string): string[] => text.split('|').map((part) => part.trim());

function parseAmount(raw: string | undefined): number | undefined {
  const value = Number((raw ?? '').replace(/[^\d,.-]/g, '').replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function build(mode: Mode, text: string, ctx: CommandContext): Built | null {
  const { i18n } = ctx;
  const t = (key: string, vars: Record<string, string> = {}): string => i18n.t(`command.qrcode.${key}`, vars);

  if (mode === 'wifi') {
    const parts = text.includes('|') ? fields(text) : text.split(/\s+/);
    const [ssid = '', password = '', ...extras] = parts;
    const words = extras.map((e) => e.toLowerCase());
    const open  = words.some((w) => ['aberta', 'aberto', 'open', 'nopass', 'sem'].includes(w));
    const security: WifiSecurity = open || password === '' ? 'nopass' : words.includes('wep') ? 'WEP' : 'WPA';
    if (ssid === '') return null;
    const hidden = words.some((w) => ['oculta', 'oculto', 'hidden'].includes(w));
    return { payload: wifiPayload(ssid, password, security, hidden), caption: t('caption_wifi', { ssid }) };
  }

  if (mode === 'contact') {
    const [name = '', phone = '', email = '', company = ''] = fields(text);
    if (name === '') return null;
    return { payload: vcardPayload({ name, phone, email, company }), caption: t('caption_contact', { name }) };
  }

  if (mode === 'pix') {
    const [key = '', value = '', name = '', city = '', description = ''] = fields(text);
    if (key === '' || name === '' || city === '') return null;
    const amount  = parseAmount(value);
    const payload = pixPayload({ key, name, city, ...(amount != null ? { amount } : {}), description });
    return {
      payload,
      caption: t(amount != null ? 'caption_pix_value' : 'caption_pix', { key, name, amount: (amount ?? 0).toFixed(2).replace('.', ',') }),
      extra:   t('pix_copy', { payload }),
    };
  }

  if (mode === 'whatsapp') {
    const [number = '', message = ''] = text.includes('|') ? fields(text) : [text.split(/\s+/)[0] ?? '', text.split(/\s+/).slice(1).join(' ')];
    if (number.replace(/\D/g, '').length < 8) return null;
    return { payload: whatsappPayload(number, message), caption: t('caption_whatsapp', { number: number.replace(/\D/g, '') }) };
  }

  if (mode === 'mail') {
    const [address = '', subject = '', body = ''] = fields(text);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return null;
    return { payload: mailPayload(address, subject, body), caption: t('caption_mail', { address }) };
  }

  if (text.replace(/\D/g, '').length < 3) return null;
  return { payload: telPayload(text), caption: t('caption_phone', { phone: text.trim() }) };
}

async function sendQr(ctx: CommandContext, payload: string, caption: string, size: number, extra?: string): Promise<void> {
  const { message, session, i18n, logger } = ctx;
  if (Array.from(payload).length > QR_MAX_CHARS) {
    await session.reply(message, i18n.t('command.qrcode.too_long', { max: String(QR_MAX_CHARS) }));
    return;
  }
  await session.reactWork(message, '⏳');
  try {
    const png = await qrPng(payload, { size });
    await session.sendMedia(message.chat.id, png, { caption, mimetype: 'image/png', quotedMessage: message });
    if (extra != null) await session.reply(message, extra);
    await session.reactWork(message, '✅');
  } catch (err) {
    logger.warn('QR: falha ao gerar', { err: String(err) });
    await session.reactWork(message, '❌');
    await session.reply(message, i18n.t('command.qrcode.error'));
  }
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;

  // Modos especiais: a primeira palavra escolhe o tipo de conteúdo.
  const { size: modeSize, words } = splitSize(ctx.args);
  const mode = MODES[(words[0] ?? '').toLowerCase()];
  if (mode != null) {
    const built = words.length > 1 ? build(mode, words.slice(1).join(' ').trim(), ctx) : null;
    if (built == null) {
      await session.reply(message, i18n.t(`command.qrcode.usage_${mode}`));
      return;
    }
    await sendQr(ctx, built.payload, built.caption, modeSize, built.extra);
    return;
  }

  const { options, rest } = parseFlags(ctx.args, ['s', 'size', 'tamanho']);
  const sizeArg = options.get('s') ?? options.get('size') ?? options.get('tamanho');
  const size    = Math.min(1000, Math.max(100, orElse(parseInt(sizeArg ?? '400', 10), 400)));

  // Se há menção, usa o número do usuário como conteúdo
  const targetInfo = resolveTarget(ctx);
  let content: string;

  if (targetInfo.origin === 'mention' || targetInfo.origin === 'quoted-author' ||
      targetInfo.origin === 'arg-number' || targetInfo.origin === 'arg-jid') {
    content = `+${targetInfo.number}`;
  } else {
    content = extractText({ ...ctx, args: rest }, 0).text;
  }

  if (content === '') {
    await session.reply(message, i18n.t('command.qrcode.usage'));
    return;
  }

  await sendQr(ctx, content, i18n.t('command.qrcode.generated', {
    content: content.slice(0, 60), ellipsis: content.length > 60 ? '...' : '',
  }), size);
}

export const meta = {
  name:        'QR Code',
  aliases:     ['qr', 'qrcode', 'qr-code', 'gerarqr', 'qrgen'],
  description: 'Gera QR Code de texto, link, número, Wi-Fi, contato, Pix e mais.',
  usage:       '!qr <texto|url> | !qr wifi Rede | senha | !qr pix chave | valor | nome | cidade | !qr zap número | mensagem',
  requiredLevel: 'user' as const,
  category:    'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
