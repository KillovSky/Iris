// `!roletarussa` - jogo de eliminação por sorte entre participantes.
//
// Uso:
//   !roletarussa entrar     → entra na rodada (janela de 30s)
//   !roletarussa ver        → mostra quem já entrou
//   !roletarussa girar      → gira a roleta (mod+ ou quem abriu a rodada)
import type { CommandContext } from '../contracts.js';
import { shortJid }            from '../../../utils/jid.js';
import { randomFloat } from '../../../utils/numbers.js';

const ENTRY_WINDOW_MS = 30_000;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 20;

interface Round { readonly players: Set<string>; readonly startedBy: string; readonly startedAt: number }
const ROUNDS = new Map<string, Round>();

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (sub === 'entrar' || sub === 'join' || sub === '') {
    let round = ROUNDS.get(chatId);
    if (round == null) {
      round = { players: new Set(), startedBy: sender.id, startedAt: Date.now() };
      ROUNDS.set(chatId, round);
    }
    if (round.players.size >= MAX_PLAYERS) {
      await session.reply(message, i18n.t('command.roletarussa.full', { max: String(MAX_PLAYERS) }));
      return;
    }
    if (round.players.has(sender.id)) {
      await session.reply(message, i18n.t('command.roletarussa.already_in', { count: String(round.players.size) }));
      return;
    }
    round.players.add(sender.id);
    await session.reply(message, i18n.t('command.roletarussa.joined', {
      count: String(round.players.size), seconds: String(ENTRY_WINDOW_MS / 1000),
    }));
    return;
  }

  if (sub === 'ver' || sub === 'show') {
    const round = ROUNDS.get(chatId);
    if (round == null || round.players.size === 0) {
      await session.reply(message, i18n.t('command.roletarussa.empty'));
      return;
    }
    await session.replyWithMentions(
      message,
      i18n.t('command.roletarussa.list', { list: [...round.players].map((p) => `• @${shortJid(p)}`).join('\n') }),
      [...round.players],
    );
    return;
  }

  if (sub === 'girar' || sub === 'spin') {
    const round = ROUNDS.get(chatId);
    if (round == null || round.players.size < MIN_PLAYERS) {
      await session.reply(message, i18n.t('command.roletarussa.not_enough', { min: String(MIN_PLAYERS) }));
      return;
    }

    const isMod = await perms.hasLevel(sender.id, 'moderator');
    if (sender.id !== round.startedBy && !isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }

    const players = [...round.players];
    const eliminated = players[Math.floor(randomFloat() * players.length)]!;
    ROUNDS.delete(chatId);

    await session.replyWithMentions(
      message,
      i18n.t('command.roletarussa.result', { eliminated: `@${shortJid(eliminated)}`, count: String(players.length) }),
      players,
    );
    return;
  }

  await session.reply(message, i18n.t('command.roletarussa.help', {
    min: String(MIN_PLAYERS), max: String(MAX_PLAYERS),
  }));
}

export const meta = {
  name:          'roletarussa',
  aliases:       ['roletarussa', 'roletadaeliminacao'],
  description:   'Jogo de eliminação por sorte entre quem entrar na rodada.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!roletarussa entrar | ver | girar',
  category:      'games',
} as const;

export default { handler, meta };
export { handler };
