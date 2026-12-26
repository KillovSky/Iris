// Jogo da velha PvP e vs IA com minimax perfeito.
//
// Subcomandos:
//   !ttt -create [@user]  → cria partida vs IA ou vs @user mencionado
//   !ttt -play <1-9>      → faz jogada na posição 1-9
//   !ttt -board           → exibe tabuleiro atual
//   !ttt -cancel          → cancela partida sem pontuação
//   !ttt -placar          → scoreboard da sessão
//   !ttt -resign          → resigna (adversário vence)
//   !ttt help             → guia de uso

import type { CommandContext } from '../contracts.js';

type Cell   = 'X' | 'O' | null;
type Board9 = [Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell];

interface TTTGame {
  readonly chatId:    string;
  readonly creatorId: string;
  playerX:            string;
  playerO:            string;
  board:              Board9;
  turn:               'X' | 'O';
  readonly startedAt: number;
  lastMoveAt:         number;
}

interface ScoreEntry { win: number; lost: number; draw: number }

const TTT_TIMEOUT = 5 * 60_000;
const IRIS_PLAYER = 'iris@s.whatsapp.net';
const games       = new Map<string, TTTGame>();
const scores      = new Map<string, ScoreEntry>();

const WIN_LINES = [
  [0,1,2],[3,4,5],[6,7,8],
  [0,3,6],[1,4,7],[2,5,8],
  [0,4,8],[2,4,6],
] as const;

function checkWinner(board: Board9): Cell {
  for (const [a, b, c] of WIN_LINES) {
    if (board[a] != null && board[a] === board[b] && board[a] === board[c]) return board[a];
  }
  return null;
}

function isDraw(board: Board9): boolean {
  return board.every((c) => c !== null) && checkWinner(board) === null;
}

function minimax(board: Board9, isMaxing: boolean, alpha: number, beta: number): number {
  const w = checkWinner(board);
  if (w === 'O') return 10;
  if (w === 'X') return -10;
  if (isDraw(board)) return 0;

  if (isMaxing) {
    let best = -Infinity;
    for (let i = 0; i < 9; i++) {
      if (board[i] !== null) continue;
      const copy = [...board] as Board9;
      copy[i] = 'O';
      best  = Math.max(best, minimax(copy, false, alpha, beta));
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (let i = 0; i < 9; i++) {
      if (board[i] !== null) continue;
      const copy = [...board] as Board9;
      copy[i] = 'X';
      best = Math.min(best, minimax(copy, true, alpha, beta));
      beta = Math.min(beta, best);
      if (beta <= alpha) break;
    }
    return best;
  }
}

function bestMove(board: Board9): number {
  let bestVal = -Infinity, bestIdx = -1;
  for (let i = 0; i < 9; i++) {
    if (board[i] !== null) continue;
    const copy = [...board] as Board9;
    copy[i] = 'O';
    const val = minimax(copy, false, -Infinity, Infinity);
    if (val > bestVal) { bestVal = val; bestIdx = i; }
  }
  return bestIdx;
}

function renderBoard(board: Board9): string {
  const s = (c: Cell, i: number): string =>
    c === 'X' ? '❌' : c === 'O' ? '⭕' : String(i + 1);
  return [
    `${s(board[6],6)} | ${s(board[7],7)} | ${s(board[8],8)}`,
    `—————————`,
    `${s(board[3],3)} | ${s(board[4],4)} | ${s(board[5],5)}`,
    `—————————`,
    `${s(board[0],0)} | ${s(board[1],1)} | ${s(board[2],2)}`,
  ].join('\n');
}

function shortJid(jid: string): string { return jid.replace(/@.*/, ''); }
function gameKey(chatId: string, creatorId: string): string { return `${chatId}:${creatorId}`; }

function ensureScore(uid: string): ScoreEntry {
  if (!scores.has(uid)) scores.set(uid, { win: 0, lost: 0, draw: 0 });
  return scores.get(uid)!;
}

function findGameForUser(chatId: string, userId: string): TTTGame | null {
  for (const [key, g] of games) {
    if (g.chatId !== chatId) continue;
    if (g.playerX !== userId && g.playerO !== userId) continue;
    if (Date.now() - g.lastMoveAt > TTT_TIMEOUT) { games.delete(key); return null; }
    return g;
  }
  return null;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, perms, i18n } = ctx;

  const chatId  = message.chat.id;
  const userId  = message.sender.id;
  const isOwner = perms.isOwner(userId);
  const sub     = (args[0] ?? 'help').toLowerCase();

  if (!message.chat.isGroup && !isOwner) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  // Placar
  if (sub === '-placar' || sub === '-score') {
    const sorted = [...scores.entries()].sort((a, b) => b[1].win - a[1].win).slice(0, 10);
    const scoresText = sorted.length === 0
      ? i18n.t('command.tictactoe.scoreboard_empty')
      : sorted.map(([uid, s], _i) =>
          i18n.t('command.tictactoe.scoreboard_entry', {
            user: shortJid(uid), score: String(s.win),
          }) + ` 😞${s.lost} 🤝${s.draw}`,
        ).join('\n');

    await session.sendText(chatId,
      i18n.t('command.tictactoe.scoreboard', { scores: scoresText }),
      { mentions: sorted.map(([uid]) => uid), quotedMessage: message },
    );
    return;
  }

  // Help
  if (sub === 'help' || sub === '-help') {
    await session.reply(message, i18n.t('command.tictactoe.help'));
    return;
  }

  // Create
  if (sub === '-create') {
    if (findGameForUser(chatId, userId) != null) {
      await session.reply(message, i18n.t('command.tictactoe.already_active'));
      return;
    }

    const mentions = (message.mentions ?? []);
    const opponent = mentions.find((j) => j !== userId) ?? IRIS_PLAYER;
    const isVsIris = opponent === IRIS_PLAYER;

    const game: TTTGame = {
      chatId,
      creatorId:  userId,
      playerX:    userId,
      playerO:    opponent,
      board:      [null,null,null, null,null,null, null,null,null],
      turn:       'X',
      startedAt:  Date.now(),
      lastMoveAt: Date.now(),
    };

    games.set(gameKey(chatId, userId), game);
    ensureScore(userId);
    ensureScore(opponent);

    const board = renderBoard(game.board);

    if (isVsIris) {
      await session.sendText(chatId,
        i18n.t('command.tictactoe.game_started_ai', {
          board,
        }),
        { mentions: [userId], quotedMessage: message },
      );
    } else {
      await session.sendText(chatId,
        i18n.t('command.tictactoe.game_started_pvp', {
          player1: shortJid(userId),
          player2: shortJid(opponent),
          board,
        }),
        { mentions: [userId, opponent], quotedMessage: message },
      );
    }
    return;
  }

  // Operações que requerem partida ativa
  const game = findGameForUser(chatId, userId);

  if (game == null && ['-play', '-board', '-resign', '-cancel'].includes(sub)) {
    await session.reply(message, i18n.t('command.tictactoe.no_game'));
    return;
  }

  if (game == null) {
    await session.reply(message, i18n.t('command.tictactoe.invalid_sub'));
    return;
  }

  switch (sub) {

    case '-board': {
      await session.reply(message, i18n.t('command.tictactoe.board_show', { board: renderBoard(game.board) }));
      break;
    }

    case '-resign': {
      const winner = game.playerX === userId ? game.playerO : game.playerX;
      ensureScore(userId).lost++;
      ensureScore(winner).win++;
      games.delete(gameKey(chatId, game.creatorId));

      const winnerName = winner === IRIS_PLAYER
        ? i18n.t('command.tictactoe.resign_winner_iris')
        : `@${shortJid(winner)}`;

      await session.sendText(chatId,
        i18n.t('command.tictactoe.resign_result', { user: shortJid(userId), winner: winnerName }),
        { mentions: [userId, ...(winner !== IRIS_PLAYER ? [winner] : [])], quotedMessage: message },
      );
      break;
    }

    case '-cancel': {
      games.delete(gameKey(chatId, game.creatorId));
      await session.reply(message, i18n.t('command.tictactoe.cancel_ok'));
      break;
    }

    case '-play': {
      const posArg = parseInt(args[1] ?? '0', 10);
      if (posArg === 0 || posArg < 1 || posArg > 9) {
        await session.reply(message,
          i18n.t('command.tictactoe.invalid_pos', { board: renderBoard(game.board) }),
        );
        return;
      }

      // Verifica turno
      const isMyTurn =
        (game.turn === 'X' && game.playerX === userId) ||
        (game.turn === 'O' && game.playerO === userId);

      if (!isMyTurn) {
        const nowPlayer = game.turn === 'X' ? game.playerX : game.playerO;
        const nextText  = nowPlayer === IRIS_PLAYER
          ? i18n.t('command.tictactoe.move_next_ai')
          : i18n.t('command.tictactoe.move_next_player', { player: shortJid(nowPlayer) });
        await session.sendText(chatId, nextText, {
          mentions:      nowPlayer !== IRIS_PLAYER ? [nowPlayer] : [],
          quotedMessage: message,
        });
        return;
      }

      const idx = posArg - 1;
      if (game.board[idx] !== null) {
        await session.reply(message,
          i18n.t('command.tictactoe.pos_taken', { pos: String(posArg), board: renderBoard(game.board) }),
        );
        return;
      }

      game.board[idx] = game.turn;
      game.lastMoveAt = Date.now();

      const winner = checkWinner(game.board);
      const draw   = isDraw(game.board);

      if (winner != null || draw) {
        games.delete(gameKey(chatId, game.creatorId));
        const w = winner === 'X' ? game.playerX : game.playerO;
        const l = winner === 'X' ? game.playerO : game.playerX;
        if (winner != null) { ensureScore(w).win++; ensureScore(l).lost++; }
        else        { ensureScore(game.playerX).draw++; ensureScore(game.playerO).draw++; }

        const boardStr = renderBoard(game.board);
        const resultText = winner != null
          ? i18n.t('command.tictactoe.game_over_win', { board: boardStr, winner: shortJid(w) })
          : i18n.t('command.tictactoe.game_over_draw', { board: boardStr });

        await session.sendText(chatId, resultText, {
          mentions:      [game.playerX, game.playerO].filter((j) => j !== IRIS_PLAYER),
          quotedMessage: message,
        });
        return;
      }

      // Próximo turno
      game.turn = game.turn === 'X' ? 'O' : 'X';

      // Turno da IA
      const isIrisTurn =
        (game.turn === 'O' && game.playerO === IRIS_PLAYER) ||
        (game.turn === 'X' && game.playerX === IRIS_PLAYER);

      if (isIrisTurn) {
        await session.sendPresence(chatId, 'composing');
        await new Promise((r) => setTimeout(r, 800));

        const aiIdx = bestMove(game.board);
        if (aiIdx !== -1) {
          game.board[aiIdx] = game.turn;
          game.lastMoveAt   = Date.now();

          const aiWinner = checkWinner(game.board);
          const aiDraw   = isDraw(game.board);

          if (aiWinner != null || aiDraw) {
            games.delete(gameKey(chatId, game.creatorId));
            const w = aiWinner === 'X' ? game.playerX : game.playerO;
            const l = aiWinner === 'X' ? game.playerO : game.playerX;
            if (aiWinner != null) { ensureScore(w).win++; ensureScore(l).lost++; }
            else          { ensureScore(game.playerX).draw++; ensureScore(game.playerO).draw++; }

            const boardStr = renderBoard(game.board);
            const resultText = aiWinner != null
              ? i18n.t('command.tictactoe.game_over_win', { board: boardStr, winner: shortJid(w) })
              : i18n.t('command.tictactoe.game_over_draw', { board: boardStr });

            await session.sendText(chatId,
              i18n.t('command.tictactoe.ai_move', {
                pos:  String(aiIdx + 1),
                board: boardStr,
                next: resultText,
              }),
            );
            return;
          }

          game.turn = game.turn === 'X' ? 'O' : 'X';
          const nextPlayer = game.turn === 'X' ? game.playerX : game.playerO;
          const nextText   = i18n.t('command.tictactoe.ai_move_next', { player: shortJid(nextPlayer) });

          await session.sendText(chatId,
            i18n.t('command.tictactoe.ai_move', {
              pos:  String(aiIdx + 1),
              board: renderBoard(game.board),
              next: nextText,
            }),
            { mentions: [nextPlayer], quotedMessage: message },
          );
          return;
        }
      }

      // PvP - informa próximo jogador
      const next     = game.turn === 'X' ? game.playerX : game.playerO;
      const nextText = i18n.t('command.tictactoe.move_next_player', { player: shortJid(next) });

      await session.sendText(chatId,
        i18n.t('command.tictactoe.move_ok', {
          pos:  String(posArg),
          board: renderBoard(game.board),
          next: nextText,
        }),
        { mentions: [next], quotedMessage: message },
      );
      break;
    }
  }
}

export const meta = {
  name:          'tictactoe',
  aliases:       ['tictactoe', 'velha', 'jogodavelha', 'ttt'],
  description:   'Jogo da velha vs IA (minimax perfeito) ou PvP.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!ttt -create [@user] | -play <1-9> | -board | -resign | -cancel | -placar',
  category:      'games',
} as const;

export default { handler, meta };
export { handler };
