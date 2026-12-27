// `!palavraencadeada` - jogo de palavras encadeadas.
//
// Uso:
//   !palavraencadeada iniciar         → começa a partida
//   !palavraencadeada <palavra>       → submete a próxima palavra (ou só digite a palavra solta)
//   !palavraencadeada placar          → mostra o placar da partida atual
//   !palavraencadeada parar           → encerra a partida (mod+)
import type { CommandContext } from '../contracts.js';
import { shortJid }            from '../../../utils/jid.js';
import { ACTIVE_GAME_HANDLERS } from '../../../plugins/game-listener/index.js';
import { randomFloat } from '../../../utils/numbers.js';

interface ChainGame {
  readonly chatId: string;
  currentWord: string;
  readonly used: Set<string>;
  readonly scores: Map<string, number>;
  readonly startedBy: string;
  lastPlayer: string | null;
}

const GAMES = new Map<string, ChainGame>();
const WORD_RE = /^[a-záàâãéèêíïóôõöúçñ]{2,30}$/i;

type SubmitResult =
  | { readonly ok: true;  readonly word: string; readonly letter: string }
  | { readonly ok: false; readonly reason: 'invalid_format' }
  | { readonly ok: false; readonly reason: 'repeated';     readonly word: string }
  | { readonly ok: false; readonly reason: 'wrong_letter'; readonly letter: string; readonly current: string };

function normalize(word: string): string {
  return word.trim().toLowerCase();
}

function lastLetter(word: string): string {
  return word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').slice(-1);
}

function firstLetter(word: string): string {
  return word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').slice(0, 1);
}

/** Validação + aplicação PURA da submissão de palavra - sem I/O, sem enviar mensagem. */
function submitWord(game: ChainGame, userId: string, rawWord: string): SubmitResult {
  const word = normalize(rawWord);
  if (!WORD_RE.test(word)) return { ok: false, reason: 'invalid_format' };
  if (game.used.has(word))  return { ok: false, reason: 'repeated', word };
  if (firstLetter(word) !== lastLetter(game.currentWord)) {
    return { ok: false, reason: 'wrong_letter', letter: lastLetter(game.currentWord).toUpperCase(), current: game.currentWord };
  }

  game.used.add(word);
  game.currentWord = word;
  game.lastPlayer  = userId;
  game.scores.set(userId, (game.scores.get(userId) ?? 0) + 1);

  return { ok: true, word, letter: lastLetter(word).toUpperCase() };
}

/**
 * Resposta "solta" (sem `!palavraencadeada` na frente) - registrada em `ACTIVE_GAME_HANDLERS` enquanto
 * a partida está rolando no grupo.
 */
async function handleRawAnswer(
  chatId: string, userId: string, answer: string, extras: Record<string, unknown>,
): Promise<boolean> {
  const game = GAMES.get(chatId);
  if (game == null) return false;
  if (!WORD_RE.test(normalize(answer))) return false; // não parece nem tentativa de palavra — ignora, sem resposta

  const session = extras['session'] as CommandContext['session'];
  const i18n    = extras['i18n']    as CommandContext['i18n'];
  const result  = submitWord(game, userId, answer);

  if (result.ok) {
    await session.sendText(chatId, i18n.t('command.palavraencadeada.accepted', {
      word: result.word, letter: result.letter,
    })).catch(() => void 0);
  } else if (result.reason === 'repeated') {
    await session.sendText(chatId, i18n.t('command.palavraencadeada.repeated', { word: result.word })).catch(() => void 0);
  } else if (result.reason === 'wrong_letter') {
    await session.sendText(chatId, i18n.t('command.palavraencadeada.wrong_letter', {
      letter: result.letter, current: result.current,
    })).catch(() => void 0);
  }
  // 'invalid_format' não deveria acontecer aqui (já filtrado acima), mas se
  // acontecer, ignora silenciosamente em vez de responder.
  return true;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, arg, session, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.palavraencadeada.help'));
    return;
  }

  if (sub === 'iniciar' || sub === 'start') {
    if (GAMES.has(chatId)) {
      await session.reply(message, i18n.t('command.palavraencadeada.already_running'));
      return;
    }
    const starterWords = ['casa', 'tempo', 'grupo', 'festa', 'viagem', 'comida'];
    const first = starterWords[Math.floor(randomFloat() * starterWords.length)] ?? 'casa';

    GAMES.set(chatId, {
      chatId, currentWord: first, used: new Set([first]),
      scores: new Map(), startedBy: sender.id, lastPlayer: null,
    });
    ACTIVE_GAME_HANDLERS.set(chatId, handleRawAnswer);

    await session.reply(message, i18n.t('command.palavraencadeada.started', { word: first }));
    return;
  }

  if (sub === 'placar' || sub === 'score') {
    const game = GAMES.get(chatId);
    if (game == null || game.scores.size === 0) {
      await session.reply(message, i18n.t('command.palavraencadeada.no_score'));
      return;
    }
    const lines = [...game.scores.entries()].sort((a, b) => b[1] - a[1])
      .map(([uid, pts], idx) => `${idx + 1}º. @${shortJid(uid)} — ${pts} palavra(s)`);
    await session.replyWithMentions(message, i18n.t('command.palavraencadeada.score', { list: lines.join('\n') }), [...game.scores.keys()]);
    return;
  }

  if (sub === 'parar' || sub === 'stop') {
    const game = GAMES.get(chatId);
    if (game == null) {
      await session.reply(message, i18n.t('command.palavraencadeada.not_running'));
      return;
    }
    const isMod = await perms.hasLevel(sender.id, 'moderator');
    if (sender.id !== game.startedBy && !isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    GAMES.delete(chatId);
    ACTIVE_GAME_HANDLERS.delete(chatId);
    await session.reply(message, i18n.t('command.palavraencadeada.stopped', { word: game.currentWord }));
    return;
  }

  // submissão de palavra
  const game = GAMES.get(chatId);
  if (game == null) {
    await session.reply(message, i18n.t('command.palavraencadeada.help'));
    return;
  }

  const result = submitWord(game, sender.id, arg);
  if (!result.ok) {
    if (result.reason === 'invalid_format') {
      await session.reply(message, i18n.t('command.palavraencadeada.invalid_format'));
    } else if (result.reason === 'repeated') {
      await session.reply(message, i18n.t('command.palavraencadeada.repeated', { word: result.word }));
    } else {
      await session.reply(message, i18n.t('command.palavraencadeada.wrong_letter', {
        letter: result.letter, current: result.current,
      }));
    }
    return;
  }

  await session.reply(message, i18n.t('command.palavraencadeada.accepted', {
    word: result.word, letter: result.letter,
  }));
}

export const meta = {
  name:          'palavraencadeada',
  aliases:       ['palavraencadeada', 'wordchain', 'encadeada'],
  description:   'Jogo de palavras encadeadas — cada palavra começa com a última letra da anterior.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!palavraencadeada iniciar | <palavra> | placar | parar',
  category:      'games',
} as const;

export default { handler, meta };
export { handler };
