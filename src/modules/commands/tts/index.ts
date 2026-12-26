// Text-to-Speech via @killovsky/gtts.
//
//   Responda msg + !tts          → lê em PT-BR
//   !tts <texto>                 → lê em PT-BR
//   !tts en <texto>              → lê em inglês
//   !tts ingles <texto>          → alias amigável
//   !tts -lang en <texto>        → flag explícita
//   !tts langs                   → idiomas disponíveis
import { createRequire }                     from 'node:module';
import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue }                       from '../../../utils/dialogue.js';
import { extractText }                       from '../../../utils/smart-input.js';
import { resolveLanguage }                   from '../../../utils/smart-input.js';
import { convertToVoiceNote }                from '../audio/ffmpeg.service.js';

const require = createRequire(import.meta.url);

interface GttsModule {
  create(lang: string, text: string, download: boolean, path: string): Promise<GttsResp>;
  languages(): Record<string, string>;
}
interface GttsResp {
  error:      boolean;
  code:       number;
  error_msg?: string;
  gtts:       { buffer?: Buffer; local?: string };
}

function loadGtts(): GttsModule | null {
  try { return require('@killovsky/gtts') as GttsModule; }
  catch { return null; }
}

/** Detecta idioma nos primeiros args e retorna { lang, textArgs }. */
function detectLang(args: readonly string[]): { lang: string; textArgs: readonly string[] } {
  let lang     = 'pt';
  let startIdx = 0;

  if (args[0] === '-lang' && args[1] != null) {
    lang     = resolveLanguage(args[1]) ?? args[1];
    startIdx = 2;
  } else if (args[0] != null && resolveLanguage(args[0]) != null) {
    lang     = resolveLanguage(args[0]) ?? 'pt';
    startIdx = 1;
  }

  return { lang, textArgs: args.slice(startIdx) };
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, sql, i18n, argl } = ctx;

  const sub = argl[0]?.toLowerCase();

  if (sub === 'help' || sub === '--help') {
    await session.reply(message, await getDialogue(sql, i18n, 'tts', 'help', 'command.tts.help'));
    return;
  }

  if (sub === 'langs' || sub === 'idiomas' || sub === 'list') {
    const gtts = loadGtts();
    if (gtts == null) {
      await session.reply(message, await getDialogue(sql, i18n, 'tts', 'unavailable', 'command.tts.unavailable'));
      return;
    }
    const langs = gtts.languages();
    const list  = Object.entries(langs).slice(0, 40)
      .map(([code, name]) => `• \`${code}\` — ${name}`)
      .join('\n');
    await session.reply(message, i18n.t('command.tts.langs', { list }));
    return;
  }

  const gtts = loadGtts();
  if (gtts == null) {
    await session.reply(message, await getDialogue(sql, i18n, 'tts', 'unavailable', 'command.tts.unavailable'));
    return;
  }

  const { lang, textArgs } = detectLang(ctx.args);

  const finalText = textArgs.length !== 0 && !Number.isNaN(textArgs.length)
    ? textArgs.join(' ').trim()
    : extractText(ctx, 0).text;

  if (finalText === "") {
    await session.reply(message, await getDialogue(sql, i18n, 'tts', 'no_text', 'command.tts.no_text'));
    return;
  }

  await session.reactWork(message, '🔊');

  try {
    const res = await gtts.create(lang, finalText.slice(0, 500), false, '');

    if (res.error || res.gtts.buffer == null) {
      await session.reactWork(message, '❌');
      await session.reply(message, await getDialogue(sql, i18n, 'tts', 'error', 'command.tts.error'));
      return;
    }

    // Google TTS retorna MP3 puro - o WhatsApp só reconhece nota de voz
    // (ptt) reproduzível inline se os bytes forem REALMENTE Ogg/Opus, não
    // apenas um mimetype "de mentira" em cima de um MP3.
    const converted = await convertToVoiceNote(Buffer.from(res.gtts.buffer));
    if (!converted.success || converted.buffer.length === 0) {
      // Fallback: manda como áudio normal (não-ptt) em vez de falhar de vez —
      // ainda toca, só não aparece como bolha de nota de voz.
      await session.sendMedia(message.chat.id, Buffer.from(res.gtts.buffer), {
        mimetype:      'audio/mpeg',
        ptt:           false,
        quotedMessage: message,
      });
      await session.reactWork(message, '✅');
      return;
    }

    await session.sendMedia(message.chat.id, converted.buffer, {
      mimetype:      'audio/ogg; codecs=opus',
      ptt:           true,
      quotedMessage: message,
    });
    await session.reactWork(message, '✅');
  } catch {
    await session.reactWork(message, '❌');
    await session.reply(message, await getDialogue(sql, i18n, 'tts', 'error', 'command.tts.error'));
  }
}

export const meta = {
  name:          'tts',
  aliases:       ['tts', 'falar', 'speak', 'say', 'gtts'],
  description:   'Converte texto em áudio via Google TTS.',
  requiredLevel: 'user' as const,
  usage:         '!tts [idioma] <texto> | !tts langs',
  category:      'media',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
