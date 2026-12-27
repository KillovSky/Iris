// Resume um texto longo de forma legível - sem IA externa.
//
// Uso:
//   Responda uma msg longa com !resumo   → resume a mensagem
//   !resumo <texto longo>               → resume o texto fornecido
//   !resumo -n 3                        → top 3 frases principais
//   !resumo stats                       → apenas estatísticas do texto
import type { CommandModule, CommandContext } from '../contracts.js';
import { extractText, parseFlags } from '../../../utils/smart-input.js';

const STOP_PT = new Set([
  'a','o','e','de','do','da','em','um','uma','para','com','por','que','se',
  'na','no','ao','às','os','as','seu','sua','meu','me','te','isso','este',
  'esta','mas','ou','nem','já','mais','menos','muito','como','quando','onde',
  'então','porque','pois','porém','contudo','portanto','assim','ainda','só',
  'bem','vai','vem','foi','são','ser','ter','não','sim','eu','tu','ele','ela',
  'nós','vocês','eles','elas','the','is','are','was','were','and','or','but',
]);

function tokenize(text: string): string[] {
  return text.toLowerCase()
    .replace(/[^a-záéíóúâêîôûãõçüà\s]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_PT.has(w));
}

function scoreSentences(text: string, topN: number): string[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20);

  if (sentences.length <= topN) return sentences;

  // Frequência de tokens no texto completo
  const freq: Record<string, number> = {};
  for (const tok of tokenize(text)) {
    freq[tok] = (freq[tok] ?? 0) + 1;
  }

  // Score de cada frase = soma das freq dos seus tokens
  const scored = sentences.map((s) => {
    const score = tokenize(s).reduce((acc, t) => acc + (freq[t] ?? 0), 0);
    return { s, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, topN)
    .sort((a, b) => sentences.indexOf(a.s) - sentences.indexOf(b.s))
    .map((x) => x.s);
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).length;
}

function charCount(text: string): number {
  return text.replace(/\s/g, '').length;
}

function avgWordsPerSentence(text: string): number {
  const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 5);
  if (sentences.length === 0) return 0;
  return Math.round(wordCount(text) / sentences.length);
}

function estimateReadTime(text: string): string {
  const wpm = 200; // palavras por minuto média
  const mins = Math.max(1, Math.round(wordCount(text) / wpm));
  return `~${mins} min`;
}

// Resumo de link: busca a página e extrai o texto visível por regex.

const FETCH_TIMEOUT_MS = 8_000;
const MAX_HTML_BYTES   = 2_000_000; // Teto de 2 MB por página.

const URL_RE = /^https?:\/\/[^\s]+$/i;

const ENTITIES: Readonly<Record<string, string>> = {
  '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'",
};

// Passada única: "&amp;lt;" vira "&lt;", sem decodificar duas vezes.
function decodeEntities(html: string): string {
  return html.replace(/&(?:nbsp|amp|lt|gt|quot|#\d+);/g, (entity) => {
    const named = ENTITIES[entity];
    if (named != null) return named;
    const code = Number(entity.slice(2, -1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

function htmlToText(html: string): string {
  const withoutJunk = html
    .replace(/<script[\s\S]*?<\/script\b[^>]*>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style\b[^>]*>/gi, ' ')
    .replace(/<!--[\s\S]*?--!?>/g, ' ')
    .replace(/<(nav|header|footer|aside|form)[\s\S]*?<\/\1>/gi, ' ');

  const blockBreaks = withoutJunk.replace(/<\/(p|div|li|h[1-6]|br)>/gi, '\n');
  const stripped = blockBreaks.replace(/<[^>]+>/g, ' ');

  return decodeEntities(stripped)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

async function fetchArticleText(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => { controller.abort(); }, FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; IrisBot/1.0; +resumo)' },
    });

    if (!res.ok) return null;

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('text/html') && !contentType.includes('text/plain')) return null;

    const reader = res.body?.getReader();
    if (reader == null) return null;

    let received = 0;
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_HTML_BYTES) { reader.cancel().catch(() => { /* best-effort abort */ }); break; }
      chunks.push(value);
    }

    const html = Buffer.concat(chunks).toString('utf-8');
    const text = htmlToText(html);
    return text.length > 100 ? text : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const { flags, options, rest } = parseFlags(ctx.args, ['n']);

  const onlyStats = flags.has('stats') || flags.has('stat') || rest[0] === 'stats';
  const topN = Math.min(10, Math.max(1, parseInt(options.get('n') ?? '3', 10)));

  let text: string;
  let origin: string;

  if (rest[0] != null && URL_RE.test(rest[0])) {
    await session.reply(message, i18n.t('command.resumo.fetching'));
    const fetched = await fetchArticleText(rest[0]);

    if (fetched == null) {
      await session.reply(message, i18n.t('command.resumo.fetch_failed'));
      return;
    }
    text = fetched;
    origin = 'link';
  } else {
    // Extrai texto de args ou mensagem citada
    const extracted = extractText({ ...ctx, args: rest }, 0);
    text = extracted.text;
    origin = extracted.origin;
  }

  if (text === "" || wordCount(text) < 20) {
    await session.reply(message, i18n.t('command.resumo.usage'));
    return;
  }

  const words    = wordCount(text);
  const chars    = charCount(text);
  const readTime = estimateReadTime(text);
  const avgWps   = avgWordsPerSentence(text);
  const originNote = origin === 'link' ? ' _(artigo do link)_' : origin !== 'args' ? ' _(mensagem citada)_' : '';

  if (onlyStats) {
    await session.reply(message, i18n.t('command.resumo.stats', {
      origin_note: originNote, words, chars, read_time: readTime, avg_wps: avgWps,
    }));
    return;
  }

  const topSentences = scoreSentences(text, topN);

  if (topSentences.length === 0) {
    await session.reply(message, i18n.t('command.resumo.no_sentences'));
    return;
  }

  const bullets = topSentences.map((s, i) => `${i + 1}. ${s}`).join('\n\n');

  await session.reply(message, i18n.t('command.resumo.result', {
    origin_note: originNote, bullets, words, sentences: topSentences.length, read_time: readTime,
  }));
}

export const meta = {
  name:        'Resumo',
  aliases:     ['resumo','resumir','summary','tldr','tl;dr','sintetizar','sinopse'],
  description: 'Resume textos longos ou artigos de um link. Responda uma mensagem longa com !resumo!',
  usage:       '!resumo [texto|link] | responda msg com !resumo | !resumo -n 5 | !resumo stats',
  requiredLevel: 'user' as const,
  category:    'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
