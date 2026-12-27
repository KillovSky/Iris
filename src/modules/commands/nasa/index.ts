// Astronomy Picture of the Day (APOD) da NASA.
//
// Uso:
//   !nasa              → APOD do dia
//   !nasa <YYYY-MM-DD> → APOD de data específica
//   !nasa random       → APOD de data aleatória (1996–hoje)
//   !nasa help         → ajuda

import type { ApodResponse } from '@killovsky/nasa';
import type { CommandModule, CommandContext } from '../contracts.js';
import { randomFloat } from '../../../utils/numbers.js';

/** O módulo aceita datas a partir de 1996. */
const FIRST_APOD_DATE = '1996-01-01';

/** Os campos ausentes da API chegam como `false`. */
function textOf(value: string | false, fallback = ''): string { return value === false ? fallback : value; }

function isValidDate(s: string): boolean { return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)); }
function randomApodDate(): string {
  const start = new Date(FIRST_APOD_DATE).getTime();
  return new Date(start + randomFloat() * (Date.now() - start)).toISOString().split('T')[0]!;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n, logger } = ctx;

  if (args[0] === 'help' || args[0] === '--help') {
    await session.reply(message, i18n.t('command.nasa.help')); return;
  }

  // A API atual do APOD não exige chave; `nasaApiKey` só é repassada se existir.
  const cfgSvc = ctx.indexer.serviceOrNull<{ get(k: string): unknown }>('iris/config');
  const configuredKey = cfgSvc?.get('nasaApiKey');
  const apiKey = typeof configuredKey === 'string' && configuredKey !== '' ? configuredKey : undefined;

  let date = '';
  if (args[0]?.toLowerCase() === 'random') date = randomApodDate();
  else if (args[0] != null && isValidDate(args[0])) date = args[0];
  else if (args[0] != null) { await session.reply(message, i18n.t('command.nasa.invalid_date')); return; }

  await session.reactWork(message, '🌌');

  try {
    const { getAPOD } = await import('@killovsky/nasa');
    const result: ApodResponse = await getAPOD({
      ...(date !== '' ? { date } : {}),
      ...(apiKey !== undefined ? { apiKey } : {}),
    });

    if (result.error) {
      await session.reactWork(message, '❌');
      await session.reply(message, result.code === 429 ? i18n.t('command.nasa.rate_limit') : i18n.t('command.nasa.error'));
      return;
    }

    const { nasa } = result;
    const copyright = nasa.copyright !== false ? nasa.copyright.replace(/\n/g, ' ').trim() : 'NASA';
    const isVideo   = nasa.media_type !== 'image';
    const imageUrl  = result.best_image !== false ? result.best_image : '';
    const videoUrl  = textOf(nasa.video_url, textOf(nasa.permalink));

    const caption = i18n.t(isVideo ? 'command.nasa.result_video' : 'command.nasa.result_image', {
      title:       textOf(nasa.title, 'N/A'),
      date:        textOf(nasa.date),
      explanation: textOf(nasa.explanation_text).slice(0, 800),
      copyright,
      url:         videoUrl,
    });

    logger.debug('NASA APOD', { date: nasa.date, type: nasa.media_type });

    if (!isVideo && imageUrl !== '') {
      try { await session.sendMedia(message.chat.id, imageUrl, { caption, quotedMessage: message }); }
      catch { await session.reply(message, i18n.t('command.nasa.link_fallback', { caption, url: imageUrl })); }
    } else {
      await session.reply(message, caption);
    }
    await session.reactWork(message, '✅');

  } catch (err) {
    logger.error('NASA error', { error: String(err) });
    await session.reactWork(message, '❌');
    await session.reply(message, i18n.t('command.nasa.error'));
  }
}

export const meta = {
  name: 'nasa', aliases: ['nasa','apod','space','cosmos','astronomia'],
  description: 'Astronomy Picture of the Day da NASA.',
  requiredLevel: 'user' as const, usage: '!nasa [YYYY-MM-DD | random]', category: 'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
