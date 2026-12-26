// Edição de áudio com FFmpeg.
//
//   !audio fine              → voz fina
//   !audio fat               → voz grossa
//   !audio nightcore         → nightcore
//   !audio slow              → câmera lenta
//   !audio fast              → acelerado
//   !audio deep              → voz profunda
//   !audio robot             → voz robótica
//   !audio vibra [freq]      → vibrato
//   !audio reverse           → inverte áudio
//   !audio blown             → distorção crusher
//   !audio elevate [vol]     → amplifica volume
//   !audio octasound [hz]    → efeito 8D parcial
//   !audio bass [f] [g]      → boost de graves
//   !audio speed [tempo]     → atempo
//   !audio jazz/classical/rock → EQ temático
import type { CommandModule, CommandContext }                    from '../contracts.js';
import { AUDIO_FILTERS, AUDIO_FILTER_IDS, applyAudioFilter, type MediaType } from './ffmpeg.service.js';
import { resolveQuotedMedia }                                    from '../../../utils/quoted-resolver.js';
import { getDialogue }                                           from '../../../utils/dialogue.js';

function resolveMedia(ctx: CommandContext): { buffer?: Buffer | undefined; url?: string | undefined; type: MediaType } | null {
  const m = resolveQuotedMedia(ctx, 'audio') ?? resolveQuotedMedia(ctx, 'video');
  if (m == null) return null;
  return { buffer: m.buffer ?? undefined, url: m.url ?? undefined, type: m.kind === 'video' ? 'video' : 'audio' };
}

async function fetchBuffer(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch { return null; }
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger } = ctx;

  const filterId    = (args[0] ?? '').toLowerCase().replace(/^-+/, '');
  const extraParams = args.slice(1).map((a) => { const n = Number(a); return isNaN(n) ? a : n; });

  if (filterId === "" || filterId === 'help' || filterId === 'lista') {
    const lines = AUDIO_FILTER_IDS.map((id) => {
      const f   = AUDIO_FILTERS[id]!;
      const def = f.defaults.length !== 0 && !Number.isNaN(f.defaults.length) ? ` [${f.defaults.join(', ')}]` : '';
      return `  *!audio ${id}${def}* — ${i18n.t(f.descKey)}`;
    });
    await session.reply(message, [
      i18n.t('audio.help_title'), '',
      ...lines, '',
      i18n.t('audio.help_footer'),
    ].join('\n'));
    return;
  }

  if (AUDIO_FILTERS[filterId] == null) {
    await session.reply(message, i18n.t('audio.invalid_filter', {
      name: filterId, valid: AUDIO_FILTER_IDS.join(', '),
    }));
    return;
  }

  const media = resolveMedia(ctx);
  if (media == null) {
    await session.reply(message, await getDialogue(sql, i18n, 'audio', 'no_media', 'audio.no_media'));
    return;
  }

  await session.reactWork(message, '⏳');
  await session.reply(message, i18n.t('audio.processing', { filter: filterId }));

  let inputBuf: Buffer | null = media.buffer ?? null;
  if (inputBuf == null && media.url != null) inputBuf = await fetchBuffer(media.url);

  if (inputBuf?.length == null) {
    await session.reactWork(message, '❌');
    await session.reply(message, await getDialogue(sql, i18n, 'audio', 'download_error', 'audio.download_error'));
    return;
  }

  const filterDef      = AUDIO_FILTERS[filterId];
  const resolvedParams = extraParams.length > 0 ? extraParams : filterDef.defaults;
  const result         = await applyAudioFilter(inputBuf, filterId, media.type, resolvedParams);

  if (!result.success) {
    logger.warn('audio:ffmpeg', { filterId, error: result.error });
    await session.reactWork(message, '❌');
    if (result.error === 'ffmpeg_not_installed') {
      await session.reply(message, i18n.t('audio.ffmpeg_missing'));
    } else {
      await session.reply(message, await getDialogue(sql, i18n, 'audio', 'process_error', 'audio.process_error'));
    }
    return;
  }

  await session.sendMedia(message.chat.id, result.buffer, {
    mimetype:      media.type === 'video' ? 'video/mp4' : 'audio/mpeg',
    caption:       i18n.t('audio.result_caption', { filter: filterId }),
    quotedMessage: message,
  });
  await session.reactWork(message, '✅');
}

export const meta = {
  name:          'audio',
  aliases:       [
    'audio', 'som', 'voz', 'efeito',
    'fine', 'fat', 'nightcore', 'slow', 'fast', 'deep',
    'robot', 'vibra', 'blown', 'elevate', 'bass',
    'jazz', 'classical', 'rock', 'octasound',
  ],
  description:   'Edita áudio/vídeo com efeitos FFmpeg.',
  category:      'media',
  requiredLevel: 'user' as const,
  usage:         '!audio <filtro> [params] (cite um áudio ou vídeo)',
} as const;

export const module: CommandModule = { handler, meta };
export default module;
