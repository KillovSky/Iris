// Tradução inteligente via Google Translate público (sem API key).
//
//   Responda uma mensagem + !trad          → traduz para PT-BR automaticamente
//   !trad <texto>                          → detecta idioma e traduz para PT-BR
//   !trad en <texto>                       → traduz para inglês
//   !trad ingles <texto>                   → mesmo acima (alias amigável)
//   !trad pt>en <texto>                    → de PT para EN explicitamente
//   !trad idiomas                          → lista os idiomas disponíveis
import https from 'node:https';
import type { CommandModule, CommandContext } from '../contracts.js';
import { waitReply }     from '../../../utils/dialogue.js';
import { extractText, resolveLanguage, usageTip } from '../../../utils/smart-input.js';
import { translateThrottle } from '../../../utils/translate-throttle.js';

/** Idiomas suportados pelo endpoint de tradução - reexportado para uso por `!idioma`. */
export const LANGS: Record<string, string> = {
  pt: 'Português', en: 'Inglês',    es: 'Espanhol',   fr: 'Francês',
  de: 'Alemão',    it: 'Italiano',  ja: 'Japonês',    ko: 'Coreano',
  zh: 'Chinês',    ru: 'Russo',     ar: 'Árabe',      hi: 'Hindi',
  tr: 'Turco',     nl: 'Holandês',  pl: 'Polonês',    sv: 'Sueco',
  da: 'Dinamarquês', fi: 'Finlandês', no: 'Norueguês', uk: 'Ucraniano',
  cs: 'Tcheco',    ro: 'Romeno',    hu: 'Húngaro',    el: 'Grego',
  th: 'Tailandês', vi: 'Vietnamita', id: 'Indonésio', ms: 'Malaio',
  he: 'Hebraico',  fa: 'Persa',
};

/** Chama o endpoint público (não-oficial, sem API key) do Google Translate. */
export function fetchTranslate(text: string, target: string, source = 'auto'): Promise<{ translated: string; detected: string }> {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams({ client: 'gtx', sl: source, tl: target, dt: 't', q: text });
    const url = `https://translate.googleapis.com/translate_a/single?${params.toString()}`;
    const req = https.get(url, { timeout: 10_000 }, (res) => {
      let data = '';
      res.on('data', (d: Buffer) => { data += d.toString(); });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data) as [[string, string, string?][], unknown, string];
          const translated = (parsed[0]).map((seg) => seg[0]).join('');
          const detected   = (parsed[2] as string | undefined) ?? source;
          resolve({ translated: translated.trim(), detected });
        } catch { reject(new Error('Parse error')); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, argl, sql } = ctx;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.tradutor.help'));
    return;
  }

  // !trad idiomas
  if (argl[0] === 'idiomas' || argl[0] === 'langs') {
    const list = Object.entries(LANGS).map(([k, v]) => `*${k}* — ${v}`).join('\n');
    await session.reply(message, i18n.t('command.tradutor.languages', { list }));
    return;
  }

  // Parsing inteligente de idioma + texto
  let sourceLang = 'auto';
  let targetLang = 'pt';
  let textSkip   = 0;

  const first = argl[0] ?? '';

  // Formato "pt>en"
  if (first.includes('>')) {
    const [s = '', t = ''] = first.split('>');
    const sCode = resolveLanguage(s) ?? s;
    const tCode = resolveLanguage(t) ?? t;
    if (LANGS[sCode] != null && LANGS[tCode] != null) {
      sourceLang = sCode; targetLang = tCode; textSkip = 1;
    }
  } else {
    // Alias amigável de idioma (ingles, japones, etc.) ou código ISO
    const resolved = resolveLanguage(first);
    if (resolved != null && LANGS[resolved] != null) {
      targetLang = resolved; textSkip = 1;
    } else if (LANGS[first] != null) {
      targetLang = first; textSkip = 1;
    }
  }

  // Extrai texto de args OU da mensagem citada
  // Permite: responder uma mensagem qualquer com !trad e ela é traduzida.
  const { text, origin } = extractText(ctx, textSkip);

  if (text === "") {
    await session.reply(message, usageTip(
      '!trad [idioma] <texto>',
      'Responda qualquer mensagem com !trad para traduzi-la automaticamente! 🚀',
    ));
    return;
  }

  if (text.length > 1000) {
    await session.reply(message, i18n.t('command.tradutor.too_long'));
    return;
  }

  // Indicador de origem para o usuário saber de onde veio o texto
  const originNote = origin !== 'args'
    ? i18n.t('command.tradutor.quoted_note')
    : '';

  await session.reply(message, await waitReply(sql, i18n));

  if (!translateThrottle.tryReserve()) {
    // Endpoint compartilhado e limitado por IP (ver utils/translate-throttle.ts).
    await session.reply(message, i18n.t('command.tradutor.rate_limited'));
    return;
  }

  try {
    const { translated, detected } = await fetchTranslate(text, targetLang, sourceLang);
    const detectedName = LANGS[detected] ?? detected;
    const targetName   = LANGS[targetLang] ?? targetLang;

    await session.reply(message, i18n.t('command.tradutor.result', {
      detected: detectedName, target: targetName, origin_note: originNote, translated,
    }));
  } catch {
    await session.reply(message, i18n.t('command.tradutor.error'));
  }
}

export const meta = {
  name:        'Tradutor',
  aliases:     ['trad','tradutor','traduzir','translate','tr','traduz'],
  description: 'Traduz textos para qualquer idioma. Responda uma mensagem com !trad para traduzir!',
  usage:       '!trad [idioma] <texto> | responda uma mensagem com !trad | !trad idiomas',
  requiredLevel: 'user' as const,
  category:    'tools',
} as const;

export default { handler, meta } satisfies CommandModule;
