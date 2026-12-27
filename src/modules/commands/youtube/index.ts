// Busca e download de vídeos/áudios do YouTube.
//
//   !yt <busca>         → lista os 5 primeiros resultados
//   !yt <busca> -mp3    → download áudio (nota de voz PTT)
//   !yt <busca> -mp4    → download vídeo MP4
//   !yt <busca> -info   → informações sem download
//   !yt <url> -mp3/mp4  → download direto por URL
//   !yt <url do YouTube> → informações do vídeo (sem flag)
//   !play <busca>       → alias -mp3 (primeiro resultado que não seja transmissão ao vivo)
//   !video <busca>      → alias -mp4
//   !play <busca> -n 3  → baixa o 3º resultado da busca
//   !play 2             → baixa o 2º item da última lista que você pediu (vale por 10 min);
//                         !video 2 baixa em vídeo
//   !tiktok|!insta|!reels <url> → vídeo por padrão; -mp3 pega só o áudio
import { join }        from 'node:path';
import { tmpdir }      from 'node:os';
import { unlink }      from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import type { CommandContext } from '../contracts.js';
import { getDialogue }        from '../../../utils/dialogue.js';
import { IRIS_CONFIG_DEFAULTS } from '../../../config/schema.js';
import type { YoutubeDlConfig } from '../../../config/schema.js';
import { Gate }        from '../../../utils/gate.js';
import { stringify } from '../../../utils/stringify.js';

interface YtdlExecMod {
  default?: YtdlFn;
  (url: string, opts: Record<string, unknown>): Promise<Record<string, unknown>>;
}
type YtdlFn = (url: string, opts: Record<string, unknown>) => Promise<Record<string, unknown>>;

const MAX_AUDIO_SECS = 600;
const MAX_VIDEO_SECS = 300;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const TMP_DIR        = join(tmpdir(), 'iris-yt');

interface VideoInfo {
  id:       string;
  title:    string;
  url:      string;
  duration: number;
  views:    number;
  channel:  string;
}

interface DlResult { path: string; duration: number; title: string; size: number; format: 'ogg' | 'mp3'; }

function fmtDur(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
}

function fmtViews(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function tmpPath(ext: string): string {
  return join(TMP_DIR, `${randomBytes(8).toString('hex')}.${ext}`);
}

/** Lê `config.youtube`, já mesclado com o `config.json`. */
function getYtConfig(ctx: CommandContext): YoutubeDlConfig {
  const cfgSvc = ctx.indexer.serviceOrNull<{ get(k: string): unknown }>('iris/config');
  return (cfgSvc?.get('youtube') as YoutubeDlConfig | undefined) ?? IRIS_CONFIG_DEFAULTS.youtube;
}

/** Resolve `'auto'` para o binário do ffmpeg instalado via @ffmpeg-installer/ffmpeg. */
async function resolveFfmpegLocation(location: string): Promise<string> {
  if (location !== 'auto') return location;
  try {
    const mod = await import('@ffmpeg-installer/ffmpeg') as unknown as { path: string };
    return mod.path;
  } catch {
    return '';
  }
}

/** Converte um MP3 para OGG/Opus mono. */
/** Shape mínimo e encadeável do comando fluent-ffmpeg usado aqui. */
interface FfmpegChain {
  audioChannels:    (n: number) => FfmpegChain;
  audioCodec:       (c: string) => FfmpegChain;
  toFormat:         (f: string) => FfmpegChain;
  addOutputOptions: (o: string) => FfmpegChain;
  save:             (p: string) => FfmpegChain;
  on:               (event: 'end' | 'error', cb: (err?: Error) => void) => FfmpegChain;
}

async function convertToOpusOgg(inputPath: string): Promise<string | null> {
  // Importação dinâmica de fluent-ffmpeg - mesmo padrão testado em
  // commands/audio/ffmpeg.service.ts (variáveis tipadas explicitamente
  // evitam inferência incorreta do Promise.all com tipos heterogêneos).
  let ffmpegMod:     { default: unknown };
  let ffmpegPathMod: { path: string };
  try {
    [ffmpegMod, ffmpegPathMod] = await Promise.all([
      import('fluent-ffmpeg') as unknown as Promise<{ default: unknown }>,
      import('@ffmpeg-installer/ffmpeg') as unknown as Promise<{ path: string }>,
    ]);
  } catch {
    return null;
  }

  try {
    const ffmpeg = ffmpegMod.default as {
      (path: string): FfmpegChain;
      setFfmpegPath: (p: string) => void;
    };
    ffmpeg.setFfmpegPath(ffmpegPathMod.path);

    const outPath = tmpPath('ogg');
    const cmd = ffmpeg(inputPath)
      .audioChannels(1)
      .audioCodec('libopus')
      .toFormat('ogg')
      .addOutputOptions('-avoid_negative_ts make_zero')
      .save(outPath);

    return await new Promise<string | null>((resolve) => {
      cmd
        .on('end', () => { resolve(outPath); })
        .on('error', () => { resolve(null); });
    });
  } catch {
    return null;
  }
}

const SOCIAL_HOSTS = [
  'youtube.com', 'youtu.be',
  'instagram.com', 'instagr.am',
  'tiktok.com', 'vm.tiktok.com',
  'twitter.com', 'x.com', 't.co',
  'facebook.com', 'fb.watch',
  'reddit.com', 'v.redd.it',
  'pinterest.com',
  'twitch.tv', 'clips.twitch.tv',
  'dailymotion.com', 'vimeo.com',
  'soundcloud.com',
];

/** Hostname de um link, com ou sem `http(s)://`; `null` se não der para interpretar. */
function hostOf(s: string): string | null {
  try {
    return new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** `true` só para o próprio domínio ou um subdomínio dele (não aceita `evil.com/youtube.com`). */
function isHost(host: string, domains: readonly string[]): boolean {
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

export function isURL(s: string): boolean {
  if (/^https?:\/\//i.test(s)) return true;
  if (/\s/.test(s)) return false;
  const host = hostOf(s);
  return host != null && isHost(host, SOCIAL_HOSTS);
}

export function isSocialUrl(s: string): boolean {
  const host = hostOf(s);
  return host != null && isHost(host, SOCIAL_HOSTS) && !isHost(host, ['youtube.com', 'youtu.be']);
}

function stripFlags(args: readonly string[], flags: string[]): string {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (a.toLowerCase() === '-n' && /^\d{1,2}$/.test(args[i + 1] ?? '')) { i++; continue; }
    if (!flags.includes(a.toLowerCase())) out.push(a);
  }
  return out.join(' ').trim();
}

/** Posição pedida com `-n <número>` (começa em 1). */
export function readPick(args: readonly string[]): number | null {
  const at = args.findIndex((a) => a.toLowerCase() === '-n');
  const value = at >= 0 ? Number(args[at + 1]) : NaN;
  return Number.isInteger(value) && value >= 1 && value <= 10 ? value : null;
}

const YOUTUBE_URL = /^https?:\/\/(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)\//i;

/** Último resultado de busca por usuário e conversa, para `!play 2`. */
const LIST_TTL = 10 * 60_000;
const lastLists = new Map<string, { at: number; results: VideoInfo[] }>();

export function rememberList(key: string, results: VideoInfo[], now = Date.now()): void {
  lastLists.set(key, { at: now, results });
}

export function recallList(key: string, now = Date.now()): VideoInfo[] | null {
  const entry = lastLists.get(key);
  if (entry == null) return null;
  if (now - entry.at > LIST_TTL) { lastLists.delete(key); return null; }
  return entry.results;
}

/** Escolhe o resultado a baixar: o pedido por posição ou o primeiro que não seja transmissão ao vivo. */
export function chooseResult(results: readonly VideoInfo[], pick: number | null): VideoInfo | null {
  if (pick != null) return results[pick - 1] ?? null;
  return results.find((v) => v.duration > 0) ?? null;
}

/** Limita os downloads simultâneos, para não esgotar CPU, disco e banda do servidor. */
const downloads = new Gate(2);

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback;
}

/** Converte a saída de `yt-dlp --flat-playlist` na lista de vídeos, sem repetidos. */
export function parseSearchEntries(data: unknown, limit = 5): VideoInfo[] {
  const entries = (data as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(entries)) return [];

  const seen = new Set<string>();
  const out: VideoInfo[] = [];
  for (const v of entries as (Record<string, unknown> | null)[]) {
    const id = text(v?.['id'], '');
    if (v == null || id === '' || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      title:    text(v['title'], 'Sem título'),
      url:      `https://youtu.be/${id}`,
      // Transmissões ao vivo vêm sem duração e ficam com 0.
      duration: Math.floor(Number(v['duration'] ?? 0)),
      views:    Number(v['view_count'] ?? 0),
      channel:  text(v['channel'], text(v['uploader'], 'N/A')),
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** Busca no YouTube pelo próprio yt-dlp (`ytsearchN:`). */
async function ytSearch(query: string, limit = 5): Promise<VideoInfo[]> {
  try {
    const ytdl = await import('youtube-dl-exec') as unknown as YtdlExecMod;
    const exec = ytdl.default ?? ytdl;
    const data = await exec(`ytsearch${limit}:${query}`, {
      dumpSingleJson: true,
      flatPlaylist:   true,
      quiet:          true,
      noWarnings:     true,
    });
    return parseSearchEntries(data, limit);
  } catch {
    return [];
  }
}

async function dlAudio(url: string, cfg: YoutubeDlConfig): Promise<DlResult | null> {
  try {
    const { mkdir } = await import('node:fs/promises');
    await mkdir(TMP_DIR, { recursive: true });

    const ytdl  = await import('youtube-dl-exec') as unknown as YtdlExecMod;
    const exec  = ytdl.default ?? ytdl;
    if (typeof exec !== 'function') return null;

    const mp3Path        = cfg.audio.o !== 'auto' ? cfg.audio.o : tmpPath('mp3');
    const ffmpegLocation  = await resolveFfmpegLocation(cfg.audio.ffmpegLocation);

    // Cada chave do config.json vira uma flag do yt-dlp.
    const info = await exec(url, {
      ...cfg.audio,
      o:              mp3Path,
      ffmpegLocation,
      noPlaylist:     true,
      matchFilter:    `duration < ${MAX_AUDIO_SECS}`,
      quiet:          true,
      // `noSimulate` é obrigatório: só com `dumpSingleJson` o yt-dlp não baixa nada.
      dumpSingleJson: true,
      noSimulate:     true,
    });

    // O WhatsApp só exibe como nota de voz em OGG/Opus mono.
    const oggPath = await convertToOpusOgg(mp3Path);
    // Só apaga o mp3 intermediário se a conversão deu certo - senão o mp3
    // É o arquivo final e apagá-lo aqui deixaria nada pra enviar.
    if (oggPath != null) await unlink(mp3Path).catch(() => void 0);

    const finalPath = oggPath ?? mp3Path;
    const { statSync } = await import('node:fs');
    let size = 0;
    try { size = statSync(finalPath).size; } catch { /* ignore */ }

    return {
      path:     finalPath,
      duration: Number(info['duration'] ?? 0),
      title:    stringify(info['title'] ?? 'Áudio'),
      size,
      format:   oggPath != null ? 'ogg' : 'mp3',
    };
  } catch { return null; }
}

interface DlVideoResult { path: string; duration: number; title: string; size: number; }

/**
 * Baixa o vídeo LOCALMENTE via yt-dlp e retorna o caminho do arquivo já pronto pra reenviar como
 * buffer - exatamente como `dlAudio` já faz.
 */
async function dlVideo(url: string, cfg: YoutubeDlConfig, isExternalUrl: boolean): Promise<DlVideoResult | null> {
  try {
    const { mkdir } = await import('node:fs/promises');
    await mkdir(TMP_DIR, { recursive: true });

    const ytdl  = await import('youtube-dl-exec') as unknown as YtdlExecMod;
    const exec  = ytdl.default ?? ytdl;
    if (typeof exec !== 'function') return null;

    const outPath       = cfg.video.o !== 'auto' ? cfg.video.o : tmpPath('mp4');
    const ffmpegLocation = await resolveFfmpegLocation(cfg.video.ffmpegLocation);

    const opts: Record<string, unknown> = {
      ...cfg.video,
      o:               outPath,
      ffmpegLocation,
      noPlaylist:      true,
      matchFilter:     `duration < ${MAX_VIDEO_SECS}`,
      quiet:           true,
      dumpSingleJson:  true,
      // Mesma pegadinha do áudio: sem isso, `dumpSingleJson` só SIMULA e
      // nunca baixa nada de verdade.
      noSimulate:      true,
    };
    if (isExternalUrl) delete opts['matchFilter'];

    const info = await exec(url, opts);

    const { statSync } = await import('node:fs');
    let size = 0;
    try { size = statSync(outPath).size; } catch { return null; }
    if (size === 0) return null;

    return {
      path:     outPath,
      duration: Number(info['duration'] ?? 0),
      title:    stringify(info['title'] ?? 'Vídeo'),
      size,
    };
  } catch { return null; }
}


async function fetchInfo(url: string): Promise<VideoInfo | null> {
  try {
    const ytdl = await import('youtube-dl-exec') as unknown as YtdlExecMod;
    const exec = ytdl.default ?? ytdl;
    if (typeof exec !== 'function') return null;
    const info = await exec(url, { dumpSingleJson: true, noWarnings: true, noPlaylist: true, quiet: true });
    const text = (value: unknown, fallback: string): string => (typeof value === 'string' && value !== '' ? value : fallback);
    return {
      id:       text(info['id'], ''),
      title:    text(info['title'], 'Sem título'),
      url:      text(info['webpage_url'], url),
      duration: Number(info['duration'] ?? 0),
      views:    Number(info['view_count'] ?? 0),
      channel:  text(info['channel'], text(info['uploader'], 'N/A')),
    };
  } catch { return null; }
}

/** Ponto de troca das operações externas (os testes usam dublês, sem rede). */
export const backend = { search: ytSearch, info: fetchInfo, audio: dlAudio, video: dlVideo };

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger } = ctx;
  const chatId = message.chat.id;
  const cmd    = (message.command ?? 'yt').toLowerCase();
  const listKey = `${chatId}|${message.sender.id}`;
  const t = (key: string, vars: Record<string, string> = {}): string => i18n.t(`command.youtube.${key}`, vars);
  const say = async (key: string, vars: Record<string, string> = {}): Promise<void> => {
    await session.reply(message, await getDialogue(sql, i18n, 'youtube', key, `command.youtube.${key}`, vars));
  };

  const FLAGS   = ['-mp3', '-mp4', '-info', '--info', '-audio', '-video'];
  const lowerArgs = args.map((a) => a.toLowerCase());
  const wantsAudio = ['-mp3', '-audio'].some((f) => lowerArgs.includes(f)) || ['play', 'mp3'].includes(cmd);
  const wantsVideo = ['-mp4', '-video'].some((f) => lowerArgs.includes(f)) || ['video', 'mp4', 'insta', 'tiktok', 'reels'].includes(cmd);
  const explicitAudio = ['-mp3', '-audio'].some((f) => lowerArgs.includes(f));
  const explicitVideo = ['-mp4', '-video'].some((f) => lowerArgs.includes(f));
  const isInfo  = lowerArgs.includes('-info') || lowerArgs.includes('--info');
  let query     = stripFlags(args, FLAGS);
  const pick    = readPick(args);

  if (query === '') { await say('help'); return; }

  // `!play 2`: escolhe um item da última lista mostrada a este usuário.
  let chosen: VideoInfo | null = null;
  if (/^\d{1,2}$/.test(query)) {
    chosen = recallList(listKey)?.[Number(query) - 1] ?? null;
    if (chosen == null) { await say('pick_expired'); return; }
    query = chosen.url;
  }

  const isUrlQuery = isURL(query);
  const isSocial   = isUrlQuery && isSocialUrl(query);
  const isYoutubeLink = isUrlQuery && YOUTUBE_URL.test(query);
  const wantsDownload = wantsAudio || wantsVideo || isSocial || chosen != null;

  try {
    // Informações: `-info`, ou um link do YouTube sem pedir download.
    if (isInfo || (isYoutubeLink && !wantsDownload)) {
      await session.reactWork(message, '🔍');
      const video = chosen ?? (isUrlQuery ? await backend.info(query) : (await backend.search(query, 10))[(pick ?? 1) - 1] ?? null);
      if (video == null) {
        await session.reactWork(message, '❌');
        await say('not_found', { query });
        return;
      }
      await session.reply(message, t('info_video', {
        title: video.title, channel: video.channel, duration: fmtDur(video.duration), views: fmtViews(video.views), url: video.url,
      }));
      await session.reactWork(message, '✅');
      return;
    }

    if (wantsDownload) {
      await session.reactWork(message, '⏳');
      const cfg = getYtConfig(ctx);

      // Áudio é o padrão. Sem flags, `!video`, `!tiktok`, `!insta` e `!reels` dão vídeo.
      const audio = explicitAudio || (!explicitVideo && !wantsVideo);
      let dlUrl = isUrlQuery ? query : null;

      if (dlUrl == null) {
        await session.sendPresence(chatId, 'composing');
        const results = await backend.search(query, Math.max(5, pick ?? 0));
        const video   = chooseResult(results, pick);
        if (video == null) {
          await session.reactWork(message, '❌');
          await say('not_found', { query });
          return;
        }
        const max = audio ? MAX_AUDIO_SECS : MAX_VIDEO_SECS;
        if (video.duration > max) {
          await session.reactWork(message, '❌');
          await session.reply(message, t('duration_limit', { max: String(Math.floor(max / 60)) }));
          return;
        }
        dlUrl = video.url;
        await session.reply(message, t('download_start', { title: video.title, mode: audio ? 'MP3' : 'MP4' }));
      }

      const tooBig = async (): Promise<void> => {
        await session.reactWork(message, '❌');
        await session.reply(message, t('size_limit', { max: String(Math.floor(MAX_FILE_BYTES / 1024 / 1024)) }));
      };
      const tmpFiles: string[] = [];
      const url = dlUrl;
      try {
        const { readFile } = await import('node:fs/promises');

        if (!audio) {
          const result = await downloads.run(() => backend.video(url, cfg, isSocial));
          if (result == null) { await session.reactWork(message, '❌'); await say('download_error'); return; }
          tmpFiles.push(result.path);
          if (result.size > MAX_FILE_BYTES) { await tooBig(); return; }
          await session.sendMedia(chatId, await readFile(result.path), {
            mimetype: 'video/mp4', quotedMessage: message,
            caption: t('media_caption', { emoji: '🎬', title: result.title, duration: fmtDur(result.duration) }),
          });
        } else {
          const result = await downloads.run(() => backend.audio(url, cfg));
          if (result == null) { await session.reactWork(message, '❌'); await say('download_error'); return; }
          tmpFiles.push(result.path);
          if (result.size > MAX_FILE_BYTES) { await tooBig(); return; }
          // Se a conversão pra ogg/opus falhou (ffmpeg indisponível, por ex.), envia o mp3
          // como áudio normal: um mp3 marcado como nota de voz quebra o player no WhatsApp.
          const isOgg = result.format === 'ogg';
          await session.sendMedia(chatId, await readFile(result.path), {
            mimetype: isOgg ? 'audio/ogg; codecs=opus' : 'audio/mpeg', ptt: isOgg, quotedMessage: message,
            caption: t('media_caption', { emoji: '🎵', title: result.title, duration: fmtDur(result.duration) }),
          });
        }
        await session.reactWork(message, '✅');
      } finally {
        for (const f of tmpFiles) await unlink(f).catch(() => void 0);
      }
      return;
    }

    // Busca: lista os resultados e guarda a lista para `!play 2`.
    await session.reactWork(message, '🔍');
    const results = await backend.search(query, 5);
    if (results.length === 0) {
      await session.reactWork(message, '❌');
      await say('not_found', { query });
      return;
    }
    rememberList(listKey, results);
    const list = results.map((v, i) => t('search_entry', {
      pos: String(i + 1), title: v.title, channel: v.channel,
      duration: v.duration > 0 ? fmtDur(v.duration) : 'AO VIVO', views: fmtViews(v.views), url: v.url,
    })).join('\n\n');
    await session.reply(message, t('search_header', { results: list }));
    await session.reactWork(message, '✅');
  } catch (err) {
    logger.error('youtube', { err: String(err) });
    await session.reactWork(message, '❌');
    await say('download_error');
  }
}

export const meta = {
  name:          'youtube',
  aliases:       ['yt', 'youtube', 'play', 'video', 'mp3', 'mp4', 'download', 'dl', 'insta', 'tiktok', 'reels'],
  description:   'Busca/download YouTube, Instagram, TikTok, Twitter e outros via yt-dlp.',
  requiredLevel: 'user' as const,
  usage:         '!yt <busca> | !play <busca> [-n 2] | !play 2 | !video <busca> | <url> -info | <url social>',
  category:      'utility',
} as const;

export default { handler, meta };
export { handler };
