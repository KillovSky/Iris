// Busca animes aleatórios no MyAnimeList.
//
// Subcomandos:
//   !anime             → anime aleatório do top MAL
//   !anime <nome>      → busca anime por nome (filtra dos resultados)
//   !anime help        → ajuda

import { createRequire } from 'module';
import type { CommandModule, CommandContext } from '../contracts.js';
import { waitReply }                          from '../../../utils/dialogue.js';
import { randomFloat } from '../../../utils/numbers.js';

const require = createRequire(import.meta.url);

interface MalModule {
  get(): Promise<MalResponse>;
  onlyurl(): Promise<MalResponse>;
  animes(): string[];
}

interface AnimeEntry {
  title?:    string;
  score?:    string | number;
  rank?:     string | number;
  synopsis?: string;
  image?:    string;
  url?:      string;
  type?:     string;
  episodes?: string | number;
  status?:   string;
}

interface MalResponse {
  error:    boolean;
  code:     number;
  MAL:      AnimeEntry | AnimeEntry[];
  dev_msg?: string;
  date?:    string;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n, logger } = ctx;
  const sub = args[0]?.toLowerCase();

  if (sub === 'help' || sub === '--help') {
    await session.reply(message, i18n.t('command.mal.help')); return;
  }

  await session.reply(message, await waitReply(ctx.sql, i18n));

  try {
    const mal    = require('@killovsky/mal') as MalModule;
    const result = await mal.get();

    if (result.error) {
      logger.warn('MAL: error', { code: result.code });
      await session.reply(message, i18n.t('command.mal.error')); return;
    }

    // MAL pode retornar um objeto ou array
    let anime: AnimeEntry | undefined;
    if (Array.isArray(result.MAL)) {
      // Se tem query, tenta filtrar
      if (args.length > 0) {
        const q = args.join(' ').toLowerCase();
        anime = result.MAL.find((a) =>
          a.title?.toLowerCase().includes(q) === true
        ) ?? result.MAL[Math.floor(randomFloat() * result.MAL.length)];
      } else {
        anime = result.MAL[Math.floor(randomFloat() * result.MAL.length)];
      }
    } else {
      anime = result.MAL;
    }

    if (anime == null) {
      await session.reply(message, i18n.t('command.mal.not_found')); return;
    }

    const title    = anime.title    ?? 'N/A';
    const score    = anime.score    ?? '?';
    const rank     = anime.rank     ?? '?';
    const episodes = anime.episodes ?? '?';
    const type     = anime.type     ?? '?';
    const status   = anime.status   ?? '?';
    const url      = anime.url      ?? '';
    const synopsis = (anime.synopsis ?? 'Sem sinopse disponível.').slice(0, 500);
    const image    = anime.image    ?? '';

    logger.debug('MAL anime', { title, score });

    const caption = i18n.t('command.mal.result', {
      title, score: String(score), rank: String(rank),
      episodes: String(episodes), type, status, synopsis, url,
    });

    if (image !== "") {
      try {
        await session.sendMedia(message.chat.id, image, { caption, quotedMessage: message });
        return;
      } catch { /* fallback to text */ }
    }
    await session.reply(message, caption);

  } catch (err) {
    logger.error('MAL error', { error: String(err) });
    await session.reply(message, i18n.t('command.mal.error'));
  }
}

export const meta = {
  name:          'mal',
  aliases:       ['anime', 'mal', 'myanimelist', 'animes'],
  description:   'Busca animes aleatórios ou por nome no MyAnimeList.',
  requiredLevel: 'user' as const,
  usage:         '!anime [nome]',
  category:      'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
