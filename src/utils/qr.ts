// QR Code gerado localmente (nada é enviado a serviços externos) e montagem do conteúdo de QRs
// especiais: Wi-Fi, contato (vCard), Pix, WhatsApp, e-mail e telefone.

import { createRequire } from 'node:module';

const requireCjs = createRequire(import.meta.url);

interface QrEngine {
  addData(data: string): void;
  make(): void;
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
}
type QrEngineClass = new (typeNumber: number, level: number) => QrEngine;

export type QrLevel = 'L' | 'M' | 'Q' | 'H';

export const QR_MAX_CHARS = 900;

/** Matriz de módulos (`true` = escuro). */
export function qrMatrix(text: string, level: QrLevel = 'M'): boolean[][] {
  const Engine = requireCjs('qrcode-terminal/vendor/QRCode') as QrEngineClass;
  const levels = requireCjs('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel') as Record<QrLevel, number>;
  const qr = new Engine(-1, levels[level]);
  // O codificador grava um byte por caractere: o texto entra já em bytes UTF-8.
  qr.addData(Buffer.from(text, 'utf-8').toString('latin1'));
  qr.make();
  const count = qr.getModuleCount();
  return Array.from({ length: count }, (_row, r) => Array.from({ length: count }, (_cell, c) => qr.isDark(r, c)));
}

export interface QrPngOptions {
  /** Lado aproximado da imagem, em pixels. */
  readonly size?:  number;
  readonly level?: QrLevel;
}

/** Desenha o QR em PNG (preto sobre branco, com margem de 4 módulos). */
export async function qrPng(text: string, options: QrPngOptions = {}): Promise<Buffer> {
  const matrix = qrMatrix(text, options.level ?? 'M');
  const quiet  = 4;
  const modules = matrix.length + quiet * 2;
  const scale   = Math.max(2, Math.round((options.size ?? 400) / modules));
  const side    = modules * scale;
  const pixels  = Buffer.alloc(side * side, 255);

  matrix.forEach((row, r) => {
    row.forEach((dark, c) => {
      if (!dark) return;
      for (let y = 0; y < scale; y++) {
        const start = ((r + quiet) * scale + y) * side + (c + quiet) * scale;
        pixels.fill(0, start, start + scale);
      }
    });
  });

  const { default: sharp } = await import('sharp');
  return sharp(pixels, { raw: { width: side, height: side, channels: 1 } }).png().toBuffer();
}

// ----------------------------------------------------------------------------
// Conteúdo dos QRs especiais
// ----------------------------------------------------------------------------

/** Escapa `\ ; , : "` nos campos do formato `WIFI:`. */
const wifiEscape = (value: string): string => value.replace(/([\\;,:"])/g, '\\$1');

export type WifiSecurity = 'WPA' | 'WEP' | 'nopass';

export function wifiPayload(ssid: string, password: string, security: WifiSecurity = 'WPA', hidden = false): string {
  const parts = [`T:${security}`, `S:${wifiEscape(ssid)}`];
  if (security !== 'nopass') parts.push(`P:${wifiEscape(password)}`);
  if (hidden) parts.push('H:true');
  return `WIFI:${parts.join(';')};;`;
}

/** Escapa `\ ; ,` e quebras de linha nos campos do vCard. */
const vcardEscape = (value: string): string => value.replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');

export interface ContactFields {
  readonly name:     string;
  readonly phone?:   string;
  readonly email?:   string;
  readonly company?: string;
}

export function vcardPayload(fields: ContactFields): string {
  return [
    'BEGIN:VCARD', 'VERSION:3.0',
    `FN:${vcardEscape(fields.name)}`,
    ...(fields.company != null && fields.company !== '' ? [`ORG:${vcardEscape(fields.company)}`] : []),
    ...(fields.phone != null && fields.phone !== '' ? [`TEL;TYPE=CELL:${fields.phone.replace(/[^\d+]/g, '')}`] : []),
    ...(fields.email != null && fields.email !== '' ? [`EMAIL:${fields.email}`] : []),
    'END:VCARD',
  ].join('\n');
}

/** CRC-16/CCITT-FALSE (polinômio 0x1021, valor inicial 0xFFFF), usado no BR Code do Pix. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(text, 'utf-8')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const tlv = (id: string, value: string): string => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** Remove acentos e caracteres fora de ASCII imprimível, como o BR Code exige. */
const asciiOnly = (value: string, max: number): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, max);

export interface PixFields {
  readonly key:          string;
  readonly name:         string;
  readonly city:         string;
  /** Valor em reais; sem valor, o pagador digita o quanto quiser. */
  readonly amount?:      number;
  readonly description?: string;
  readonly txid?:        string;
}

/** Pix estático ("copia e cola"): BR Code EMV com CRC no final. */
export function pixPayload(fields: PixFields): string {
  const note        = asciiOnly(fields.description ?? '', 40);
  const description = note !== '' ? tlv('02', note) : '';
  const account     = tlv('26', tlv('00', 'br.gov.bcb.pix') + tlv('01', fields.key.trim()) + description);
  const amount      = fields.amount != null && fields.amount > 0 ? tlv('54', fields.amount.toFixed(2)) : '';
  const cleanTxid   = (fields.txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25);
  const txid        = cleanTxid !== '' ? cleanTxid : '***';
  const body = tlv('00', '01') + account + tlv('52', '0000') + tlv('53', '986') + amount
    + tlv('58', 'BR') + tlv('59', asciiOnly(fields.name, 25).toUpperCase()) + tlv('60', asciiOnly(fields.city, 15).toUpperCase())
    + tlv('62', tlv('05', txid)) + '6304';
  return body + crc16(body);
}

/** Link `wa.me` (com mensagem opcional). */
export function whatsappPayload(number: string, message = ''): string {
  const digits = number.replace(/\D/g, '');
  return `https://wa.me/${digits}${message.trim() !== '' ? `?text=${encodeURIComponent(message.trim())}` : ''}`;
}

export function mailPayload(address: string, subject = '', body = ''): string {
  const query = [
    ...(subject !== '' ? [`subject=${encodeURIComponent(subject)}`] : []),
    ...(body !== '' ? [`body=${encodeURIComponent(body)}`] : []),
  ].join('&');
  return `mailto:${address.trim()}${query !== '' ? `?${query}` : ''}`;
}

export const telPayload = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, '')}`;
