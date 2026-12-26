// Cartão de perfil em imagem (PNG 800x450), desenhado em SVG e composto pelo sharp.

import { escapeXml } from './image-text.js';

export interface ProfileCardLabels {
  readonly level:        string;
  readonly coins:        string;
  readonly messages:     string;
  readonly materials:    string;
  readonly achievements: string;
}

export interface ProfileCardData {
  readonly name:         string;
  readonly title?:       string;
  readonly rank:         string;
  readonly level:        number;
  readonly xp:           number;
  readonly required:     number;
  readonly coins:        number;
  readonly messages:     number;
  readonly materials:    number;
  readonly achievements: { readonly unlocked: number; readonly total: number };
  /** Linha sobre o estado civil, já traduzida. */
  readonly relationship: string;
  /** Texto do estado da conta (OK, avisos, banido), já traduzido. */
  readonly status:       string;
  readonly statusKind:   'ok' | 'warn' | 'ban';
  readonly labels:       ProfileCardLabels;
  /** Foto do perfil, se houver. */
  readonly avatar?:      Buffer;
}

const WIDTH  = 800;
const HEIGHT = 450;
const AVATAR = 176;

const STATUS_COLOR = { ok: '#3ddc84', warn: '#ffb020', ban: '#ff4d4d' } as const;

/** Tira emojis e caracteres de controle, que o renderizador de SVG não desenha bem. */
export function plainText(text: string, max: number): string {
  const clean = text.replace(/[\p{Extended_Pictographic}\u200d\ufe0f\p{Cc}]/gu, '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

const number = (n: number): string => n.toLocaleString('pt-BR');

function stat(x: number, y: number, label: string, value: string): string {
  return `<text x="${String(x)}" y="${String(y)}" font-size="15" fill="#9aa4bf" letter-spacing="1">${escapeXml(label.toUpperCase())}</text>`
    + `<text x="${String(x)}" y="${String(y + 30)}" font-size="26" font-weight="700" fill="#ffffff">${escapeXml(value)}</text>`;
}

export function profileCardSvg(data: ProfileCardData): Buffer {
  const cleanName = plainText(data.name, 22);
  const name     = cleanName !== '' ? cleanName : '?';
  const title    = plainText(data.title ?? '', 30);
  const pct      = Math.min(1, Math.max(0, data.xp / Math.max(data.required, 1)));
  const barWidth = 520;
  const accent   = STATUS_COLOR[data.statusKind];
  const textX    = 250;
  const status   = plainText(data.status, 22);
  // Largura aproximada do texto de estado, para encostar o ponto nele.
  const dotX     = WIDTH - 40 - status.length * 10.4 - 18;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(WIDTH)}" height="${String(HEIGHT)}" font-family="DejaVu Sans, Arial, sans-serif">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b2140"/><stop offset="1" stop-color="#0d1020"/></linearGradient>
<clipPath id="card"><rect width="${String(WIDTH)}" height="${String(HEIGHT)}" rx="28"/></clipPath></defs>
<rect width="${String(WIDTH)}" height="${String(HEIGHT)}" rx="28" fill="url(#bg)"/>
<rect x="0" y="0" width="10" height="${String(HEIGHT)}" fill="${accent}" clip-path="url(#card)"/>
<text x="${String(textX)}" y="78" font-size="38" font-weight="700" fill="#ffffff">${escapeXml(name)}</text>
<text x="${String(textX)}" y="108" font-size="18" fill="#8fb4ff">${escapeXml(plainText(data.rank, 24))}${title !== '' ? `  ·  ${escapeXml(title)}` : ''}</text>
<text x="${String(textX)}" y="158" font-size="15" fill="#9aa4bf" letter-spacing="1">${escapeXml(data.labels.level.toUpperCase())} ${String(data.level)}</text>
<text x="${String(textX + barWidth)}" y="158" font-size="15" fill="#9aa4bf" text-anchor="end">${escapeXml(number(data.xp))} / ${escapeXml(number(data.required))} XP</text>
<rect x="${String(textX)}" y="170" width="${String(barWidth)}" height="16" rx="8" fill="#262d52"/>
<rect x="${String(textX)}" y="170" width="${(barWidth * pct).toFixed(1)}" height="16" rx="8" fill="#5b8cff"/>
${stat(textX, 232, data.labels.coins, number(data.coins))}
${stat(textX + 190, 232, data.labels.messages, number(data.messages))}
${stat(textX + 380, 232, data.labels.materials, number(data.materials))}
${stat(textX, 312, data.labels.achievements, `${String(data.achievements.unlocked)}/${String(data.achievements.total)}`)}
<text x="40" y="${String(HEIGHT - 40)}" font-size="18" fill="#c8d0ee">${escapeXml(plainText(data.relationship, 40))}</text>
<circle cx="${dotX.toFixed(1)}" cy="${String(HEIGHT - 46)}" r="6" fill="${accent}"/>
<text x="${String(WIDTH - 40)}" y="${String(HEIGHT - 40)}" font-size="18" fill="#c8d0ee" text-anchor="end">${escapeXml(status)}</text>
</svg>`;
  return Buffer.from(svg);
}

/** Cartão final em PNG, com a foto (ou a inicial do nome) à esquerda. */
export async function renderProfileCard(data: ProfileCardData): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  const circle = Buffer.from(`<svg width="${String(AVATAR)}" height="${String(AVATAR)}"><circle cx="${String(AVATAR / 2)}" cy="${String(AVATAR / 2)}" r="${String(AVATAR / 2)}"/></svg>`);
  let avatar: Buffer | null = null;
  if (data.avatar != null) {
    avatar = await sharp(data.avatar, { failOn: 'none' }).resize(AVATAR, AVATAR, { fit: 'cover' })
      .composite([{ input: circle, blend: 'dest-in' }]).png().toBuffer().catch(() => null);
  }
  if (avatar == null) {
    const first   = plainText(data.name, 2).charAt(0);
    const initial = escapeXml((first !== '' ? first : '?').toUpperCase());
    avatar = await sharp(Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${String(AVATAR)}" height="${String(AVATAR)}" font-family="DejaVu Sans, Arial, sans-serif">`
      + `<circle cx="${String(AVATAR / 2)}" cy="${String(AVATAR / 2)}" r="${String(AVATAR / 2)}" fill="#33407a"/>`
      + `<text x="${String(AVATAR / 2)}" y="${String(AVATAR / 2 + 30)}" font-size="88" font-weight="700" fill="#ffffff" text-anchor="middle">${initial}</text></svg>`,
    )).png().toBuffer();
  }
  return sharp(profileCardSvg(data)).composite([{ input: avatar, left: 40, top: 60 }]).png().toBuffer();
}
