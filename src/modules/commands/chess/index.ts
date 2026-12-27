// Xadrez completo contra a Íris (IA com alpha-beta pruning) ou PvP.
//
// Subcomandos:
//   !chess -create [@user] [level]  → cria partida (vs Íris ou vs usuário mencionado)
//   !chess -play <jogada>           → faz uma jogada (notação SAN ou UCI: e2e4, Nf3, e4)
//   !chess -board                   → exibe tabuleiro visual atual
//   !chess -cancel                  → abandona/cancela a partida
//   !chess -resign                  → resigna (adversário vence com pontos)
//   !chess -moves                   → lista movimentos legais disponíveis
//   !chess -fen                     → exibe FEN atual (copiar para análise externa)
//   !chess -pgn                     → exibe PGN da partida
//   !chess -raw                     → tabuleiro em ASCII (modo monospace)
//   !chess -placar                  → scoreboard da sessão por grupo
//   !chess -hint                    → sugere a melhor jogada
//   !chess -draw / -accept          → oferece / aceita empate (a Íris aceita se não estiver melhor)

import type { CommandContext } from '../contracts.js';
import {
  applyMove, evaluate, getBestMove, getLegalMoves, isCheckmate, isDraw50, isInCheck, isInsufficientMaterial, isStalemate,
  makeInitialState, moveToSAN, parseMove, positionKey, renderASCII, renderBoard, toFEN,
  type ChessState,
} from '../../../utils/chess-engine.js';
import { orElse } from '../../../utils/or-else.js';

export interface ChessGame {
  readonly chatId: string;
  readonly creatorId: string;
  playerOne: string; // sempre brancas
  playerTwo: string; // sempre pretas (irisNumber = IA)
  state: ChessState;
  history: string[]; // jogadas SAN
  /** Chave de cada posição já ocorrida, para a repetição tripla. */
  positions: string[];
  /** Quem ofereceu empate e ainda aguarda resposta (some quando alguém joga). */
  drawOffer?: string;
  readonly level: number;
  readonly startedAt: number;
  lastMoveAt: number;
}

interface ScoreEntry {
  win: number; lost: number; draw: number;
}

const GAME_TIMEOUT_MS = 30 * 60_000; // 30 min

/** gameKey = `${chatId}:${creatorId}` */
const games = new Map<string, ChessGame>();
const scores = new Map<string, ScoreEntry>(); // userId → score

function gameKey(chatId: string, creatorId: string): string {
  return `${chatId}:${creatorId}`;
}

function findGameForUser(chatId: string, userId: string): ChessGame | null {
  for (const [, g] of games) {
    if (g.chatId === chatId && (g.playerOne === userId || g.playerTwo === userId)) {
      // Timeout
      if (Date.now() - g.lastMoveAt > GAME_TIMEOUT_MS) {
        games.delete(gameKey(g.chatId, g.creatorId));
        return null;
      }
      return g;
    }
  }
  return null;
}

function ensureScore(userId: string): ScoreEntry {
  if (!scores.has(userId)) scores.set(userId, { win: 0, lost: 0, draw: 0 });
  return scores.get(userId)!;
}

function shortJid(jid: string): string { return jid.replace(/@.*/, ''); }

function buildScoreboard(): string {
  const sorted = [...scores.entries()]
    .sort((a, b) => b[1].win - a[1].win)
    .slice(0, 10);
  if (sorted.length === 0) return '📊 Sem partidas registradas ainda.';
  return sorted.map(([uid, s], i) =>
    `${i + 1}. @${shortJid(uid)}: 🏆 ${s.win} | 😞 ${s.lost} | 🤝 ${s.draw}`,
  ).join('\n');
}

const IRIS_PLAYER = 'iris@s.whatsapp.net';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, perms, i18n, logger } = ctx;

  const chatId = message.chat.id;
  const userId = message.sender.id;
  const isOwner = perms.isOwner(userId);
  const sub = args[0]?.toLowerCase() ?? 'help';

  if (!message.chat.isGroup && !isOwner) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  logger.debug('chess', { sub, userId: shortJid(userId) });

  // -placar
  if (sub === '-placar' || sub === '-score') {
    const mentions = [...scores.keys()];
    await session.sendText(chatId, i18n.t('command.chess.scoreboard', { board: buildScoreboard() }), {
      mentions, quotedMessage: message,
    });
    return;
  }

  // -help
  if (sub === '-help' || sub === 'help') {
    await session.reply(message, i18n.t('command.chess.help'));
    return;
  }

  // -create
  if (sub === '-create') {
    if (findGameForUser(chatId, userId) != null) {
      await session.reply(message, i18n.t('command.chess.already_active'));
      return;
    }

    const mentions = (message.mentions ?? []);
    const opponent = mentions.find((j) => j !== userId) ?? IRIS_PLAYER;
    const levelArg = args.find((a) => /^\d+$/.test(a));
    const level = Math.min(10, Math.max(1, parseInt(levelArg ?? '3', 10)));

    const game: ChessGame = {
      chatId,
      creatorId: userId,
      playerOne: userId,      // brancas
      playerTwo: opponent,    // pretas
      state: makeInitialState(),
      history: [],
      positions: [positionKey(makeInitialState())],
      level,
      startedAt: Date.now(),
      lastMoveAt: Date.now(),
    };

    games.set(gameKey(chatId, userId), game);
    ensureScore(userId);
    ensureScore(opponent);

    const isVsIris = opponent === IRIS_PLAYER;
    const board = renderBoard(game.state, 'w');

    await session.sendText(chatId, i18n.t('command.chess.created', {
      white: shortJid(userId),
      black: isVsIris ? i18n.t('command.chess.iris_label') : `@${shortJid(opponent)}`,
      level, board,
      moves: getLegalMoves(game.state).map((m) => moveToSAN(game.state, m, getLegalMoves(game.state))).slice(0, 20).join(', '),
    }), {
      mentions: [userId, ...(isVsIris ? [] : [opponent])],
      quotedMessage: message,
    });
    return;
  }

  // Operações que requerem partida ativa
  const game = findGameForUser(chatId, userId);

  if (sub === '-board' || sub === '-raw' || sub === '-moves' || sub === '-fen' ||
    sub === '-pgn' || sub === '-hint' || sub === '-resign' || sub === '-cancel' ||
    sub === '-draw' || sub === '-accept' || sub === '-play') {

    if (game == null) {
      await session.reply(message, i18n.t('command.chess.no_active'));
      return;
    }

    switch (sub) {
      case '-board': {
        const pov = game.playerOne === userId ? 'w' : 'b';
        await session.reply(message, i18n.t('command.chess.board_render', { board: renderBoard(game.state, pov) }));
        break;
      }
      case '-raw': {
        await session.reply(message, i18n.t('command.chess.board_ascii', { board: renderASCII(game.state) }));
        break;
      }
      case '-moves': {
        const legal = getLegalMoves(game.state);
        await session.reply(message, i18n.t('command.chess.legal_moves', { count: legal.length, moves: legal.map((m) => moveToSAN(game.state, m, legal)).join(', ') }));
        break;
      }
      case '-fen': {
        await session.reply(message, i18n.t('command.chess.fen_output', { fen: toFEN(game.state) }));
        break;
      }
      case '-pgn': {
        const pgn = game.history.reduce((acc, san, i) => {
          if (i % 2 === 0) return acc + `${Math.floor(i / 2) + 1}. ${san} `;
          return acc + `${san} `;
        }, '');
        await session.reply(message, i18n.t('command.chess.pgn_output', { pgn: orElse(pgn.trim(), i18n.t('command.chess.pgn_empty')) }));
        break;
      }
      case '-hint': {
        const hint = getBestMove(game.state, 5);
        if (hint != null) {
          const legal = getLegalMoves(game.state);
          await session.reply(message, i18n.t('command.chess.hint', { move: moveToSAN(game.state, hint, legal) }));
        } else {
          await session.reply(message, i18n.t('command.chess.no_hint'));
        }
        break;
      }
      case '-resign': {
        const winner = game.playerOne === userId ? game.playerTwo : game.playerOne;
        ensureScore(userId).lost++;
        ensureScore(winner).win++;
        games.delete(gameKey(chatId, game.creatorId));
        await session.sendText(chatId, i18n.t('command.chess.resigned', {
          user: shortJid(userId),
          winner: winner === IRIS_PLAYER ? i18n.t('command.chess.iris_label') : `@${shortJid(winner)}`,
        }), { mentions: [userId, winner !== IRIS_PLAYER ? winner : userId], quotedMessage: message });
        break;
      }
      case '-draw': {
        if (game.playerTwo === IRIS_PLAYER) {
          // A Íris joga de pretas e só aceita se não estiver claramente melhor (mais de meio peão).
          if (-evaluate(game.state) > 50) { await session.reply(message, i18n.t('command.chess.draw_refused')); break; }
          await endByAgreement(game);
          await session.sendText(chatId, i18n.t('command.chess.draw_accepted'), { quotedMessage: message });
          break;
        }
        game.drawOffer = userId;
        await session.sendText(chatId, i18n.t('command.chess.draw_offer', { player: shortJid(userId) }), { mentions: [userId], quotedMessage: message });
        break;
      }
      case '-accept': {
        if (game.drawOffer == null || game.drawOffer === userId) {
          await session.reply(message, i18n.t('command.chess.no_draw_offer'));
          break;
        }
        await endByAgreement(game);
        await session.sendText(chatId, i18n.t('command.chess.draw_accepted'), { quotedMessage: message });
        break;
      }
      case '-cancel': {
        games.delete(gameKey(chatId, game.creatorId));
        await session.reply(message, i18n.t('command.chess.cancelled'));
        break;
      }
      case '-play': {
        const moveInput = args.slice(1).join('').trim();
        if (moveInput === "") {
          await session.reply(message, i18n.t('command.chess.move_missing'));
          return;
        }

        // Verifica se é a vez do jogador
        const isPlayerTurn =
          (game.state.turn === 'w' && game.playerOne === userId) ||
          (game.state.turn === 'b' && game.playerTwo === userId);

        if (!isPlayerTurn) {
          const currentPlayer = game.state.turn === 'w' ? game.playerOne : game.playerTwo;
          const name = currentPlayer === IRIS_PLAYER ? i18n.t('command.chess.iris_label') : `@${shortJid(currentPlayer)}`;
          await session.sendText(chatId, i18n.t('command.chess.wait_turn', { name }), {
            mentions: currentPlayer !== IRIS_PLAYER ? [currentPlayer] : [],
            quotedMessage: message,
          });
          return;
        }

        const legal = getLegalMoves(game.state);
        const move = parseMove(moveInput, game.state);

        if (move == null) {
          await session.reply(message, i18n.t('command.chess.invalid_move', {
            move: moveInput,
            legal: legal.map((m) => moveToSAN(game.state, m, legal)).join(', '),
          }));
          return;
        }

        // Aplica jogada do jogador
        const sanPlayer = moveToSAN(game.state, move, legal);
        game.state = applyMove(game.state, move);
        game.history.push(sanPlayer);
        game.positions.push(positionKey(game.state));
        delete game.drawOffer;
        game.lastMoveAt = Date.now();

        // Verifica fim de jogo após jogada do player
        const endResult = checkEndState(game, userId, message.sender.id);
        if (endResult != null) {
          const { text, mentions } = await buildEndMessage(endResult, game);
          games.delete(gameKey(chatId, game.creatorId));
          await session.sendText(chatId, i18n.t('command.chess.move_end', {
            san: sanPlayer, board: renderBoard(game.state, game.playerOne === userId ? 'w' : 'b'), text,
          }), { mentions, quotedMessage: message });
          return;
        }

        const pov = game.playerOne === userId ? 'w' : 'b';
        await session.sendText(chatId, i18n.t('command.chess.move_ok', {
          san: sanPlayer, board: renderBoard(game.state, pov), count: getLegalMoves(game.state).length,
        }), { quotedMessage: message });

        // Jogada da IA se for PvIA
        if (game.playerTwo === IRIS_PLAYER && game.state.turn === 'b') {
          await session.sendPresence(chatId, 'composing');
          const aiMove = getBestMove(game.state, game.level);
          if (aiMove != null) {
            const legalNow = getLegalMoves(game.state);
            const sanAI = moveToSAN(game.state, aiMove, legalNow);
            game.state = applyMove(game.state, aiMove);
            game.history.push(sanAI);
            game.positions.push(positionKey(game.state));
            game.lastMoveAt = Date.now();

            const aiEnd = checkEndState(game, IRIS_PLAYER, userId);
            if (aiEnd != null) {
              const { text, mentions } = await buildEndMessage(aiEnd, game);
              games.delete(gameKey(chatId, game.creatorId));
              await session.sendText(chatId, i18n.t('command.chess.ai_move_end', {
                san: sanAI, board: renderBoard(game.state, pov), text,
              }), { mentions });
              return;
            }

            const nextLegal = getLegalMoves(game.state);
            const checkNote = isInCheck(game.state, game.state.turn) ? i18n.t('command.chess.check_note') : '';
            await session.sendText(chatId, i18n.t('command.chess.ai_move_ok', {
              san: sanAI, board: renderBoard(game.state, pov), count: nextLegal.length,
              moves: nextLegal.map((m) => moveToSAN(game.state, m, nextLegal)).slice(0, 15).join(', '),
              check_note: checkNote,
            }));
          }
        }
        break;
      }
    }
  } else {
    await session.reply(message, i18n.t('command.chess.unknown_sub', { sub }));
  }
}

/** Empate por acordo: soma o empate no placar e encerra a partida. */
async function endByAgreement(game: ChessGame): Promise<void> {
  ensureScore(game.playerOne).draw++;
  ensureScore(game.playerTwo).draw++;
  games.delete(gameKey(game.chatId, game.creatorId));
}

export type EndResult = 'checkmate' | 'stalemate' | 'draw50' | 'repetition' | 'insufficient';

export function checkEndState(game: ChessGame, _lastPlayer: string, _opponentId: string): EndResult | null {
  if (isCheckmate(game.state)) return 'checkmate';
  if (isStalemate(game.state)) return 'stalemate';
  if (isInsufficientMaterial(game.state)) return 'insufficient';
  const key = positionKey(game.state);
  if (game.positions.filter((p) => p === key).length >= 3) return 'repetition';
  if (isDraw50(game.state)) return 'draw50';
  return null;
}

const DRAW_TEXT: Record<Exclude<EndResult, 'checkmate'>, string> = {
  stalemate:    '🤝 *AFOGAMENTO!* Empate por falta de movimentos.',
  draw50:       '🤝 *EMPATE!* Regra dos 50 movimentos.',
  repetition:   '🤝 *EMPATE!* A mesma posição se repetiu 3 vezes.',
  insufficient: '🤝 *EMPATE!* Material insuficiente para dar xeque-mate.',
};

async function buildEndMessage(
  result: EndResult,
  game: ChessGame,
): Promise<{ text: string; mentions: string[] }> {
  if (result === 'checkmate') {
    // Quem jogou último (turno acabou de mudar) venceu
    const winner = game.state.turn === 'w' ? game.playerTwo : game.playerOne;
    const loser = game.state.turn === 'w' ? game.playerOne : game.playerTwo;
    ensureScore(winner).win++;
    ensureScore(loser).lost++;
    const wName = winner === IRIS_PLAYER ? '🤖 Íris' : `@${shortJid(winner)}`;
    const lName = loser === IRIS_PLAYER ? '🤖 Íris' : `@${shortJid(loser)}`;
    return {
      text: `♟️ *XEQUE-MATE!*\n🏆 Vencedor: ${wName}\n😞 Perdedor: ${lName}`,
      mentions: [winner, loser].filter((j) => j !== IRIS_PLAYER),
    };
  }
  ensureScore(game.playerOne).draw++;
  ensureScore(game.playerTwo).draw++;
  return { text: DRAW_TEXT[result], mentions: [] };
}

export const meta = {
  name: 'chess',
  aliases: ['chess', 'xadrez'],
  description: 'Xadrez completo com IA alpha-beta. Jogue vs Íris ou vs outro usuário.',
  requiredLevel: 'user' as const,
  groupOnly: true,
  usage: '!chess -create [@user] [level] | -play <jogada> | -board | -resign | -placar | -hint',
  category: 'games',
} as const;

export default { handler, meta };
export { handler };