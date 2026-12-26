// Encurta URLs via TinyURL (sem API key necessária).
//
// Uso:
//   !encurtar https://link-longo.com     → encurta a URL
//   Responda msg com URL + !encurtar     → detecta e encurta a URL da mensagem
//   !encurtar                            → ajuda
import https from 'node:https';
import type { CommandModule, CommandContext } from '../contracts.js';
import { extractText }                       from '../../../utils/smart-input.js';
import { getDialogue }                       from '../../../utils/dialogue.js';

const URL_RE    = /https?:\/\/[^\s]+/;
const NOPROTO_RE = /(?:www\.)[^\s]+/;

function isUrl(s: string): boolean {
  try { new URL(s.startsWith('http') ? s : `https://${s}`); return true; }
  catch { return false; }
}

function extractUrl(text: string): string | null {
  const m = URL_RE.exec(text);
  if (m != null) return m[0];
  const m2 = NOPROTO_RE.exec(text);
  if (m2 != null) return `https://${m2[0]}`;
  return null;
}

function shortenTinyUrl(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const encoded = encodeURIComponent(url);
    const req = https.get(
      `https://tinyurl.com/api-create.php?url=${encoded}`,
      { timeout: 10_000 },
      (res) => {
        let data = '';
        res.on('data', (c: Buffer) => { data += c.toString(); });
        res.on('end', () => {
          const short = data.trim();
          if (short.startsWith('http')) resolve(short);
          else reject(new Error('Resposta inválida da TinyURL'));
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, sql, i18n, logger } = ctx;

  const { text } = extractText(ctx, 0);
  const url      = extractUrl(text);

  if (url == null || !isUrl(url)) {
    const helpText = await getDialogue(sql, i18n, 'encurtar', 'help', 'command.encurtar.help');
    await session.reply(message, helpText);
    return;
  }

  await session.reactWork(message, '⏳');

  try {
    const short = await shortenTinyUrl(url);
    await session.reactWork(message, '✅');
    const doneText = await getDialogue(sql, i18n, 'encurtar', 'done', 'command.encurtar.done', {
      original: url.length > 60 ? url.slice(0, 60) + '...' : url,
      short,
    });
    await session.reply(message, doneText);
  } catch (err) {
    logger.warn('encurtar: falha TinyURL', { err: String(err) });
    await session.reactWork(message, '❌');
    const errText = await getDialogue(sql, i18n, 'encurtar', 'error', 'command.encurtar.error');
    await session.reply(message, errText);
  }
}

export const meta = {
  name:          'encurtar',
  aliases:       ['encurtar', 'encurta', 'tinyurl', 'shorturl', 'url', 'short'],
  description:   'Encurta URLs via TinyURL. Funciona com args ou mensagens citadas.',
  usage:         '!encurtar <url> | responda msg com link + !encurtar',
  category:      'utility',
  requiredLevel: 'user' as const,
} as const;

export default { handler, meta } satisfies CommandModule;
