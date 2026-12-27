// Dados do Emoji Kitchen (Google): quais pares de emojis têm uma mistura e onde fica a imagem.

import { readFileSync } from 'node:fs';
import { randomFloat } from '../../../utils/numbers.js';

export interface KitchenPair {
  readonly left:  string;
  readonly right: string;
  readonly date:  string;
}

interface KitchenData {
  readonly dates: readonly string[];
  readonly pairs: readonly string[];
}

const BASE_URL      = 'https://www.gstatic.com/android/keyboard/emojikitchen';
const FETCH_TIMEOUT = 15_000;
const MAX_IMAGE     = 5 * 1024 * 1024;
const MAX_CACHE     = 64;

interface Index {
  readonly pairs:    Map<string, KitchenPair>;
  readonly partners: Map<string, Set<string>>;
  readonly list:     KitchenPair[];
}

let index: Index | null = null;
const imageCache = new Map<string, Buffer>();

function load(): Index {
  if (index != null) return index;
  const data = JSON.parse(readFileSync(new URL('./emoji-kitchen.json', import.meta.url), 'utf-8')) as KitchenData;
  const pairs    = new Map<string, KitchenPair>();
  const partners = new Map<string, Set<string>>();
  const list: KitchenPair[] = [];

  for (const line of data.pairs) {
    const [left = '', right = '', dateIndex = '0'] = line.split(',');
    const pair: KitchenPair = { left, right, date: data.dates[Number(dateIndex)] ?? '' };
    pairs.set(`${left}|${right}`, pair);
    list.push(pair);
    for (const [a, b] of [[left, right], [right, left]] as const) {
      const set = partners.get(a) ?? new Set<string>();
      set.add(b);
      partners.set(a, set);
    }
  }
  index = { pairs, partners, list };
  return index;
}

/** Emoji → código em hexadecimal, com os pontos de código ligados por `-`. */
export function toKey(emoji: string): string {
  return Array.from(emoji).map((c) => (c.codePointAt(0) ?? 0).toString(16)).join('-');
}

/** Código em hexadecimal → emoji. */
export function fromKey(key: string): string {
  return key.split('-').map((hex) => String.fromCodePoint(parseInt(hex, 16))).join('');
}

/** Variações do código que o Emoji Kitchen pode usar (com ou sem seletor de emoji). */
function keyCandidates(emoji: string): string[] {
  const full = toKey(emoji);
  const bare = full.split('-').filter((p) => p !== 'fe0f').join('-');
  const first = bare.split('-')[0] ?? bare;
  return [...new Set([full, bare, `${bare}-fe0f`, first, `${first}-fe0f`])];
}

/** Acha o código usado pelo dataset para um emoji, ou `null` se ele não participa. */
export function resolveKey(emoji: string): string | null {
  const { partners } = load();
  return keyCandidates(emoji).find((k) => partners.has(k)) ?? null;
}

/** Separa os emojis de um texto, sem repetir o mesmo emoji em seguida. */
export function extractEmojis(text: string, limit = 8): string[] {
  const segmenter = new Intl.Segmenter('pt', { granularity: 'grapheme' });
  const found: string[] = [];
  for (const { segment } of segmenter.segment(text)) {
    if (/\p{Extended_Pictographic}|^[0-9#*]\uFE0F?\u20E3$/u.test(segment)) found.push(segment);
    if (found.length >= limit) break;
  }
  return found;
}

/** Mistura de dois emojis, em qualquer ordem. */
export function findPair(a: string, b: string): KitchenPair | null {
  const ka = resolveKey(a);
  const kb = resolveKey(b);
  if (ka == null || kb == null) return null;
  const { pairs } = load();
  const options = [pairs.get(`${ka}|${kb}`), pairs.get(`${kb}|${ka}`)].filter((p): p is KitchenPair => p != null);
  return options.sort((x, y) => y.date.localeCompare(x.date))[0] ?? null;
}

/** Emojis que têm mistura com o emoji dado. */
export function partnersOf(emoji: string): string[] {
  const key = resolveKey(emoji);
  if (key == null) return [];
  return [...(load().partners.get(key) ?? [])].map(fromKey);
}

export function randomPair(random: () => number = randomFloat): KitchenPair {
  const { list } = load();
  return list[Math.floor(random() * list.length)] ?? list[0]!;
}

/** Esvazia o cache de imagens (usado nos testes). */
export function clearMixCache(): void {
  imageCache.clear();
}

export function stats(): { emojis: number; pairs: number } {
  const { partners, pairs } = load();
  return { emojis: partners.size, pairs: pairs.size };
}

export function mixUrl(pair: KitchenPair): string {
  const part = (key: string): string => key.split('-').map((p) => `u${p}`).join('-');
  return `${BASE_URL}/${pair.date}/${part(pair.left)}/${part(pair.left)}_${part(pair.right)}.png`;
}

/** Baixa a imagem da mistura (PNG 512x512). */
export async function fetchMix(pair: KitchenPair): Promise<Buffer> {
  const url = mixUrl(pair);
  const cached = imageCache.get(url);
  if (cached != null) return cached;

  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT) });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length === 0 || data.length > MAX_IMAGE) throw new Error('imagem inválida');

  if (imageCache.size >= MAX_CACHE) imageCache.delete(imageCache.keys().next().value as string);
  imageCache.set(url, data);
  return data;
}
