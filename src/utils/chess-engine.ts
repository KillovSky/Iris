import { orElse } from './or-else.js';
// Motor de xadrez: regras, geração de jogadas, notação e IA (alpha-beta).

export type PieceType = 'K' | 'Q' | 'R' | 'B' | 'N' | 'P';
export type Color = 'w' | 'b';

export interface Piece {
  readonly type: PieceType;
  readonly color: Color;
}

export type Square = Piece | null;
export type Board = Square[][];  // [rank 0..7][file 0..7] rank0=fileira1(brancas)

export interface CastlingRights {
  wK: boolean; wQ: boolean; bK: boolean; bQ: boolean;
}

export interface ChessState {
  board: Board;
  turn: Color;
  castling: CastlingRights;
  enPassant: [number, number] | null; // [rank, file]
  halfmoves: number;
  fullmoves: number;
}

const SYMBOLS: Record<Color, Record<PieceType, string>> = {
  w: { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙' },
  b: { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' },
};

const PIECE_VALUE: Record<PieceType, number> = {
  P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20_000,
};

export function makeInitialState(): ChessState {
  const b: Board = Array.from({ length: 8 }, () => Array(8).fill(null) as Square[]);
  const back: PieceType[] = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  for (let f = 0; f < 8; f++) {
    b[0]![f] = { type: back[f]!, color: 'w' };
    b[1]![f] = { type: 'P', color: 'w' };
    b[6]![f] = { type: 'P', color: 'b' };
    b[7]![f] = { type: back[f]!, color: 'b' };
  }
  return {
    board: b,
    turn: 'w',
    castling: { wK: true, wQ: true, bK: true, bQ: true },
    enPassant: null,
    halfmoves: 0,
    fullmoves: 1,
  };
}

export function cloneState(s: ChessState): ChessState {
  return {
    board: s.board.map((row) => [...row]),
    turn: s.turn,
    castling: { ...s.castling },
    enPassant: s.enPassant != null ? [...s.enPassant] as [number, number] : null,
    halfmoves: s.halfmoves,
    fullmoves: s.fullmoves,
  };
}

export function renderBoard(state: ChessState, pov: Color = 'w'): string {
  const ranks = pov === 'w' ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const files = pov === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const fileLbl = pov === 'w' ? 'a b c d e f g h' : 'h g f e d c b a';
  const lines: string[] = [`  ${fileLbl}`];
  for (const r of ranks) {
    const row = files.map((f) => {
      const sq = state.board[r]?.[f];
      if (sq == null) return (r + f) % 2 === 0 ? '·' : '░';
      return SYMBOLS[sq.color][sq.type];
    }).join(' ');
    lines.push(`${r + 1} ${row} ${r + 1}`);
  }
  lines.push(`  ${fileLbl}`);
  return lines.join('\n');
}

export function renderASCII(state: ChessState): string {
  const PIECE_CHARS: Record<Color, Record<PieceType, string>> = {
    w: { K: 'K', Q: 'Q', R: 'R', B: 'B', N: 'N', P: 'P' },
    b: { K: 'k', Q: 'q', R: 'r', B: 'b', N: 'n', P: 'p' },
  };
  const lines: string[] = ['  a b c d e f g h', '  +-+-+-+-+-+-+-+'];
  for (let r = 7; r >= 0; r--) {
    const row = (state.board[r] ?? []).map((sq) =>
      sq != null ? PIECE_CHARS[sq.color][sq.type] : '.'
    ).join(' ');
    lines.push(`${r + 1}|${row}|${r + 1}`);
  }
  lines.push('  +-+-+-+-+-+-+-+', '  a b c d e f g h');
  return lines.join('\n');
}

export interface Move {
  from: [number, number];
  to: [number, number];
  promotion?: PieceType;
  san?: string;
}

function inBounds(r: number, f: number): boolean {
  return r >= 0 && r < 8 && f >= 0 && f < 8;
}

function pieceAt(b: Board, r: number, f: number): Piece | null {
  return b[r]?.[f] ?? null;
}

function slidingMoves(b: Board, r: number, f: number, dirs: [number, number][]): Move[] {
  const piece = pieceAt(b, r, f)!;
  const moves: Move[] = [];
  for (const [dr, df] of dirs) {
    let nr = r + dr, nf = f + df;
    while (inBounds(nr, nf)) {
      const target = pieceAt(b, nr, nf);
      if (target == null) { moves.push({ from: [r, f], to: [nr, nf] }); }
      else {
        if (target.color !== piece.color) moves.push({ from: [r, f], to: [nr, nf] });
        break;
      }
      nr += dr; nf += df;
    }
  }
  return moves;
}

function generateMovesForPiece(state: ChessState, r: number, f: number): Move[] {
  const piece = pieceAt(state.board, r, f);
  if (piece?.color !== state.turn) return [];
  const b = state.board;
  const moves: Move[] = [];

  switch (piece.type) {
    case 'P': {
      const dir = piece.color === 'w' ? 1 : -1;
      const start = piece.color === 'w' ? 1 : 6;
      const promo = piece.color === 'w' ? 7 : 0;
      // Avanço
      if (pieceAt(b, r + dir, f) == null) {
        const isPromo = r + dir === promo;
        const promos: PieceType[] = isPromo ? ['Q', 'R', 'B', 'N'] : [undefined!];
        for (const p of promos) {
          moves.push({ from: [r, f], to: [r + dir, f], ...((p as typeof p | undefined) != null ? { promotion: p } : {}) });
        }
        // Duplo avanço inicial
        if (r === start && pieceAt(b, r + 2 * dir, f) == null) {
          moves.push({ from: [r, f], to: [r + 2 * dir, f] });
        }
      }
      // Captura diagonal
      for (const df of [-1, 1]) {
        const nr = r + dir, nf = f + df;
        if (!inBounds(nr, nf)) continue;
        const t = pieceAt(b, nr, nf);
        if (t != null && t.color !== piece.color) {
          const isPromo = nr === promo;
          const promos: PieceType[] = isPromo ? ['Q', 'R', 'B', 'N'] : [undefined!];
          for (const p of promos) {
            moves.push({ from: [r, f], to: [nr, nf], ...((p as typeof p | undefined) != null ? { promotion: p } : {}) });
          }
        }
        // En passant
        if (state.enPassant?.[0] === nr && state.enPassant[1] === nf) {
          moves.push({ from: [r, f], to: [nr, nf] });
        }
      }
      break;
    }
    case 'N': {
      for (const [dr, df] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]] as [number, number][])  {
        const nr = r + dr, nf = f + df;
        if (!inBounds(nr, nf)) continue;
        const t = pieceAt(b, nr, nf);
        if (t?.color !== piece.color) moves.push({ from: [r, f], to: [nr, nf] });
      }
      break;
    }
    case 'B': moves.push(...slidingMoves(b, r, f, [[-1, -1], [-1, 1], [1, -1], [1, 1]])); break;
    case 'R': moves.push(...slidingMoves(b, r, f, [[-1, 0], [1, 0], [0, -1], [0, 1]])); break;
    case 'Q': moves.push(...slidingMoves(b, r, f, [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]])); break;
    case 'K': {
      for (const [dr, df] of [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]] as [number, number][])  {
        const nr = r + dr, nf = f + df;
        if (!inBounds(nr, nf)) continue;
        const t = pieceAt(b, nr, nf);
        if (t?.color !== piece.color) moves.push({ from: [r, f], to: [nr, nf] });
      }
      // Roque: direito ativo, torre no lugar, casas entre eles vazias e o rei não pode estar
      // em xeque nem atravessar uma casa atacada (a casa de chegada é conferida na legalidade).
      const baseRank = piece.color === 'w' ? 0 : 7;
      const enemy: Color = piece.color === 'w' ? 'b' : 'w';
      if (r === baseRank && f === 4 && !isSquareAttacked(b, baseRank, 4, enemy)) {
        const canK = piece.color === 'w' ? state.castling.wK : state.castling.bK;
        const canQ = piece.color === 'w' ? state.castling.wQ : state.castling.bQ;
        const rookAt = (file: number): boolean => { const x = pieceAt(b, baseRank, file); return x?.type === 'R' && x.color === piece.color; };
        if (canK && rookAt(7) && pieceAt(b, baseRank, 5) == null && pieceAt(b, baseRank, 6) == null
          && !isSquareAttacked(b, baseRank, 5, enemy)) {
          moves.push({ from: [r, f], to: [baseRank, 6] });
        }
        if (canQ && rookAt(0) && pieceAt(b, baseRank, 3) == null && pieceAt(b, baseRank, 2) == null && pieceAt(b, baseRank, 1) == null
          && !isSquareAttacked(b, baseRank, 3, enemy)) {
          moves.push({ from: [r, f], to: [baseRank, 2] });
        }
      }
      break;
    }
  }
  return moves;
}

function generateAllMoves(state: ChessState): Move[] {
  const moves: Move[] = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = pieceAt(state.board, r, f);
      if (p?.color === state.turn) moves.push(...generateMovesForPiece(state, r, f));
    }
  }
  return moves;
}

export function applyMove(state: ChessState, move: Move): ChessState {
  const next = cloneState(state);
  const piece = pieceAt(next.board, move.from[0], move.from[1])!;
  const [fr, ff] = move.from;
  const [tr, tf] = move.to;

  // En passant capture
  if (piece.type === 'P' && tr === state.enPassant?.[0] && tf === state.enPassant[1]) {
    const capRank = piece.color === 'w' ? tr - 1 : tr + 1;
    next.board[capRank]![tf] = null;
  }

  // Roque: move a torre
  if (piece.type === 'K' && Math.abs(tf - ff) === 2) {
    const rookFrom = tf > ff ? 7 : 0;
    const rookTo = tf > ff ? 5 : 3;
    next.board[tr]![rookTo] = next.board[tr]![rookFrom]!;
    next.board[tr]![rookFrom] = null;
  }

  // Direitos de roque: o rei, ou uma torre saindo da casa inicial, perde o seu; capturar uma
  // torre na casa inicial tira o direito de quem a perdeu.
  const captured = pieceAt(state.board, tr, tf);
  const epCapture = piece.type === 'P' && tr === state.enPassant?.[0] && tf === state.enPassant[1];
  if (piece.type === 'K') {
    if (piece.color === 'w') { next.castling.wK = false; next.castling.wQ = false; }
    else { next.castling.bK = false; next.castling.bQ = false; }
  }
  const revoke = (rank: number, file: number): void => {
    if (rank === 0 && file === 0) next.castling.wQ = false;
    if (rank === 0 && file === 7) next.castling.wK = false;
    if (rank === 7 && file === 0) next.castling.bQ = false;
    if (rank === 7 && file === 7) next.castling.bK = false;
  };
  if (piece.type === 'R') revoke(fr, ff);
  if (captured?.type === 'R') revoke(tr, tf);

  // Promoção
  const promoted: Piece = move.promotion != null ? { type: move.promotion, color: piece.color } : piece;

  // En passant track
  next.enPassant = null;
  if (piece.type === 'P' && Math.abs(tr - fr) === 2) {
    next.enPassant = [(fr + tr) >> 1, ff];
  }

  next.board[tr]![tf] = promoted;
  next.board[fr]![ff] = null;
  // O relógio das 50 jogadas zera com movimento de peão ou captura (inclusive en passant).
  next.halfmoves = (piece.type === 'P' || captured != null || epCapture) ? 0 : state.halfmoves + 1;
  next.turn = state.turn === 'w' ? 'b' : 'w';
  if (state.turn === 'b') next.fullmoves++;
  return next;
}

export function findKing(board: Board, color: Color): [number, number] | null {
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r]?.[f];
      if (p?.type === 'K' && p.color === color) return [r, f];
    }
  }
  return null;
}

function isSquareAttacked(board: Board, r: number, f: number, by: Color): boolean {
  // Verifica peões
  const dir = by === 'w' ? 1 : -1;
  for (const df of [-1, 1]) {
    const pr = r - dir, pf = f + df;
    if (inBounds(pr, pf)) {
      const p = pieceAt(board, pr, pf);
      if (p?.type === 'P' && p.color === by) return true;
    }
  }
  // Cavalos
  for (const [dr, dff] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]] as [number, number][])  {
    const p = pieceAt(board, r + dr, f + dff);
    if (p?.type === 'N' && p.color === by) return true;
  }
  // Bispo/Rainha diagonal
  for (const [dr, dff] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as [number, number][])  {
    let nr = r + dr, nf = f + dff;
    while (inBounds(nr, nf)) {
      const p = pieceAt(board, nr, nf);
      if (p != null) { if (p.color === by && (p.type === 'B' || p.type === 'Q')) return true; break; }
      nr += dr; nf += dff;
    }
  }
  // Torre/Rainha reto
  for (const [dr, dff] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as [number, number][])  {
    let nr = r + dr, nf = f + dff;
    while (inBounds(nr, nf)) {
      const p = pieceAt(board, nr, nf);
      if (p != null) { if (p.color === by && (p.type === 'R' || p.type === 'Q')) return true; break; }
      nr += dr; nf += dff;
    }
  }
  // Rei
  for (const [dr, dff] of [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]] as [number, number][])  {
    const p = pieceAt(board, r + dr, f + dff);
    if (p?.type === 'K' && p.color === by) return true;
  }
  return false;
}

export function isInCheck(state: ChessState, color: Color): boolean {
  const kPos = findKing(state.board, color);
  if (kPos == null) return true;
  return isSquareAttacked(state.board, kPos[0], kPos[1], color === 'w' ? 'b' : 'w');
}

export function getLegalMoves(state: ChessState): Move[] {
  return generateAllMoves(state).filter((m) => {
    const next = applyMove(state, m);
    return !isInCheck(next, state.turn);
  });
}

export function isCheckmate(state: ChessState): boolean {
  return isInCheck(state, state.turn) && getLegalMoves(state).length === 0;
}

export function isStalemate(state: ChessState): boolean {
  return !isInCheck(state, state.turn) && getLegalMoves(state).length === 0;
}

export function isDraw50(state: ChessState): boolean { return state.halfmoves >= 100; }


// Tabelas posicionais (perspectiva das brancas; a fileira 0 é a das brancas).
const PAWN_TABLE = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [5, 10, 10, -20, -20, 10, 10, 5],
  [5, -5, -10, 0, 0, -10, -5, 5],
  [0, 0, 0, 20, 20, 0, 0, 0],
  [5, 5, 10, 25, 25, 10, 5, 5],
  [10, 10, 20, 30, 30, 20, 10, 10],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [0, 0, 0, 0, 0, 0, 0, 0],
];
const KNIGHT_TABLE = [
  [-50, -40, -30, -30, -30, -30, -40, -50],
  [-40, -20, 0, 5, 5, 0, -20, -40],
  [-30, 5, 10, 15, 15, 10, 5, -30],
  [-30, 0, 15, 20, 20, 15, 0, -30],
  [-30, 5, 15, 20, 20, 15, 5, -30],
  [-30, 0, 10, 15, 15, 10, 0, -30],
  [-40, -20, 0, 0, 0, 0, -20, -40],
  [-50, -40, -30, -30, -30, -30, -40, -50],
];
const BISHOP_TABLE = [
  [-20, -10, -10, -10, -10, -10, -10, -20],
  [-10, 5, 0, 0, 0, 0, 5, -10],
  [-10, 10, 10, 10, 10, 10, 10, -10],
  [-10, 0, 10, 10, 10, 10, 0, -10],
  [-10, 5, 5, 10, 10, 5, 5, -10],
  [-10, 0, 5, 10, 10, 5, 0, -10],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-20, -10, -10, -10, -10, -10, -10, -20],
];
const KING_TABLE = [
  [20, 30, 10, 0, 0, 10, 30, 20],
  [20, 20, 0, 0, 0, 0, 20, 20],
  [-10, -20, -20, -20, -20, -20, -20, -10],
  [-20, -30, -30, -40, -40, -30, -30, -20],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
];
const TABLES: Partial<Record<PieceType, number[][]>> = { P: PAWN_TABLE, N: KNIGHT_TABLE, B: BISHOP_TABLE, K: KING_TABLE };

/** Avaliação estática em centipeões, do ponto de vista das brancas (positivo = brancas melhor). */
export function evaluate(state: ChessState): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = state.board[r]?.[f];
      if (p == null) continue;
      const table = TABLES[p.type];
      const bonus = table == null ? 0 : (p.color === 'w' ? table[r]?.[f] : table[7 - r]?.[f]) ?? 0;
      score += p.color === 'w' ? PIECE_VALUE[p.type] + bonus : -(PIECE_VALUE[p.type] + bonus);
    }
  }
  return score;
}

// ---------------------------------------------------------------------------
// Busca
// ---------------------------------------------------------------------------

const MATE = 100_000;

class TimeUp extends Error {}

interface SearchContext {
  readonly deadline: number;
  readonly quiesce:  boolean;
  readonly now:      () => number;
  nodes:             number;
  /** Quando `false` o limite de tempo é ignorado (profundidade 1 sempre termina). */
  timed:             boolean;
}

const sideScore = (state: ChessState): number => (state.turn === 'w' ? evaluate(state) : -evaluate(state));

function isCapture(state: ChessState, move: Move): boolean {
  return state.board[move.to[0]]?.[move.to[1]] != null
    || (state.board[move.from[0]]?.[move.from[1]]?.type === 'P' && state.enPassant?.[0] === move.to[0] && state.enPassant[1] === move.to[1]);
}

const sameMove = (a: Move | undefined, b: Move): boolean =>
  a?.from[0] !== undefined && a.from[0] === b.from[0] && a.from[1] === b.from[1] && a.to[0] === b.to[0] && a.to[1] === b.to[1] && a.promotion === b.promotion;

/**
 * Capturas valiosas primeiro (valor da vítima menos o do atacante), depois promoções; `first` vai na
 * frente.
 */
function orderMoves(state: ChessState, moves: Move[], first?: Move): Move[] {
  const score = (m: Move): number => {
    if (sameMove(first, m)) return 1_000_000;
    const victim = state.board[m.to[0]]?.[m.to[1]];
    const mover  = state.board[m.from[0]]?.[m.from[1]];
    let value = 0;
    if (victim != null) value += 10 * PIECE_VALUE[victim.type] - (mover != null ? PIECE_VALUE[mover.type] / 100 : 0);
    else if (isCapture(state, m)) value += 10 * PIECE_VALUE.P;
    if (m.promotion != null) value += PIECE_VALUE[m.promotion];
    return value;
  };
  return moves.map((m) => ({ m, v: score(m) })).sort((x, y) => y.v - x.v).map((x) => x.m);
}

function tick(ctx: SearchContext): void {
  if ((++ctx.nodes & 1023) === 0 && ctx.timed && ctx.now() > ctx.deadline) throw new TimeUp();
}

/** Continua só com capturas até a posição acalmar, para não errar trocas no horizonte. */
function quiescence(state: ChessState, alpha: number, beta: number, ctx: SearchContext, depth: number): number {
  tick(ctx);
  const stand = sideScore(state);
  if (depth >= 6 || stand >= beta) return stand >= beta ? beta : stand;
  let best = Math.max(alpha, stand);
  const forcing = getLegalMoves(state).filter((m) => isCapture(state, m) || m.promotion != null);
  for (const move of orderMoves(state, forcing)) {
    const score = -quiescence(applyMove(state, move), -beta, -best, ctx, depth + 1);
    if (score >= beta) return beta;
    if (score > best) best = score;
  }
  return best;
}

function negamax(state: ChessState, depth: number, alpha: number, beta: number, ply: number, ctx: SearchContext): number {
  tick(ctx);
  const moves = getLegalMoves(state);
  if (moves.length === 0) return isInCheck(state, state.turn) ? -MATE + ply : 0;
  if (depth <= 0) return ctx.quiesce ? quiescence(state, alpha, beta, ctx, 0) : sideScore(state);

  let best = -Infinity;
  for (const move of orderMoves(state, moves)) {
    const score = -negamax(applyMove(state, move), depth - 1, -beta, -alpha, ply + 1, ctx);
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

interface Profile {
  readonly maxDepth: number;
  readonly timeMs:   number;
  readonly quiesce:  boolean;
  /** Margem em centipeões dentro da qual a IA pode escolher uma jogada pior (níveis baixos). */
  readonly slack:    number;
}

/** Perfil de força por nível (1-10). */
export function levelProfile(level: number): Profile {
  const l = Math.max(1, Math.min(10, Math.round(level)));
  if (l <= 3) return { maxDepth: 2, timeMs: 250, quiesce: false, slack: l === 1 ? 160 : l === 2 ? 90 : 40 };
  if (l <= 6) return { maxDepth: 4, timeMs: 700, quiesce: true, slack: 0 };
  if (l <= 9) return { maxDepth: 6, timeMs: 1_500, quiesce: true, slack: 0 };
  return { maxDepth: 8, timeMs: 3_000, quiesce: true, slack: 0 };
}

export interface SearchOptions {
  readonly random?: () => number;
  readonly now?:    () => number;
}

/**
 * Melhor jogada para o nível (1-10): aprofundamento iterativo com ordenação de jogadas, quiescência (a
 * partir do nível 4) e limite de tempo, para não travar o bot.
 */
export function getBestMove(state: ChessState, level: number, options: SearchOptions = {}): Move | null {
  const legal = getLegalMoves(state);
  if (legal.length === 0) return null;
  if (legal.length === 1) return legal[0] ?? null;

  const profile = levelProfile(level);
  const now     = options.now ?? Date.now;
  const random  = options.random ?? Math.random;
  const ctx: SearchContext = { deadline: now() + profile.timeMs, quiesce: profile.quiesce, now, nodes: 0, timed: false };

  let scored: { move: Move; score: number }[] = legal.map((move) => ({ move, score: 0 }));
  let previousBest: Move | undefined;

  for (let depth = 1; depth <= profile.maxDepth; depth++) {
    ctx.timed = depth > 1;
    const round: { move: Move; score: number }[] = [];
    let best: { move: Move; score: number } | undefined;
    try {
      let alpha = -Infinity;
      for (const move of orderMoves(state, legal, previousBest)) {
        const exact = profile.slack > 0;     // com margem de erro é preciso o valor exato de cada jogada
        const score = -negamax(applyMove(state, move), depth - 1, -Infinity, exact ? Infinity : -alpha, 1, ctx);
        round.push({ move, score });
        // Com poda, só uma jogada que SUPERA o melhor valor tem valor exato; as demais voltam
        // limitadas pela janela e não podem entrar em empate com a melhor.
        if (best == null || score > best.score) best = { move, score };
        if (score > alpha) alpha = score;
      }
    } catch (err) {
      if (!(err instanceof TimeUp)) throw err;
      break;                      // a rodada incompleta é descartada
    }
    scored = profile.slack > 0 ? round : (best != null ? [best] : round);
    previousBest = best?.move;
    if ((best?.score ?? 0) > MATE - 100) break;   // mate encontrado
  }

  const top = Math.max(...scored.map((x) => x.score));
  const pool = scored.filter((x) => x.score >= top - profile.slack);
  return (pool[Math.floor(random() * pool.length)] ?? pool[0])?.move ?? legal[0] ?? null;
}

/** Notação SAN completa: desambiguação (`Nbd2`, `R1a3`), captura, promoção e `+`/`#`. */
export function moveToSAN(state: ChessState, move: Move, legal: Move[] = getLegalMoves(state)): string {
  const piece = state.board[move.from[0]]?.[move.from[1]];
  if (piece == null) return '';
  const files = 'abcdefgh';
  const target = `${files[move.to[1]] ?? ''}${String(move.to[0] + 1)}`;
  const capture = isCapture(state, move);

  let text: string;
  if (piece.type === 'K' && Math.abs(move.to[1] - move.from[1]) === 2) {
    text = move.to[1] > move.from[1] ? 'O-O' : 'O-O-O';
  } else if (piece.type === 'P') {
    text = `${capture ? `${files[move.from[1]] ?? ''}x` : ''}${target}${move.promotion != null ? `=${move.promotion}` : ''}`;
  } else {
    const rivals = legal.filter((m) =>
      !(m.from[0] === move.from[0] && m.from[1] === move.from[1])
      && m.to[0] === move.to[0] && m.to[1] === move.to[1]
      && state.board[m.from[0]]?.[m.from[1]]?.type === piece.type);
    let from = '';
    if (rivals.length > 0) {
      const sameFile = rivals.some((m) => m.from[1] === move.from[1]);
      const sameRank = rivals.some((m) => m.from[0] === move.from[0]);
      if (!sameFile) from = files[move.from[1]] ?? '';
      else if (!sameRank) from = String(move.from[0] + 1);
      else from = `${files[move.from[1]] ?? ''}${String(move.from[0] + 1)}`;
    }
    text = `${piece.type}${from}${capture ? 'x' : ''}${target}`;
  }

  const after = applyMove(state, move);
  if (isInCheck(after, after.turn)) text += getLegalMoves(after).length === 0 ? '#' : '+';
  return text;
}

/** Forma comparável de uma jogada digitada: sem `+ # ! ? x = -`, com `0-0` = `O-O`. */
function normalizeMoveText(text: string): string {
  const clean = text.trim().replace(/0/g, 'O').replace(/[+#!?x=:-]/gi, '');
  if (clean === '') return '';
  if (/^o+$/i.test(clean)) return clean.toUpperCase();
  const first = clean[0] ?? '';
  const isPiece = /[KQRNB]/.test(first) || /[kqrn]/.test(first);
  return isPiece ? first.toUpperCase() + clean.slice(1).toLowerCase() : clean.toLowerCase();
}

/**
 * `true` se a posição não tem material para dar mate (R x R, R+C x R, R+B x R, ou bispos da mesma
 * cor).
 */
export function isInsufficientMaterial(state: ChessState): boolean {
  const minors: { type: PieceType; color: Color; squareColor: number }[] = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = state.board[r]?.[f];
      if (p == null || p.type === 'K') continue;
      if (p.type !== 'N' && p.type !== 'B') return false;
      minors.push({ type: p.type, color: p.color, squareColor: (r + f) % 2 });
    }
  }
  if (minors.length <= 1) return true;
  return minors.every((m) => m.type === 'B') && minors.every((m) => m.squareColor === minors[0]?.squareColor);
}

/** Chave da posição para repetição: peças, vez, direitos de roque e en passant (sem os contadores). */
export function positionKey(state: ChessState): string {
  return toFEN(state).split(' ').slice(0, 4).join(' ');
}

/**
 * Lê uma jogada digitada: UCI (`e2e4`, `e7e8q`), SAN (`Nf3`, `exd5`, `Nbd2`, `O-O`, `e8=Q`) ou só o
 * destino (`e4`).
 */
export function parseMove(input: string, state: ChessState): Move | null {
  const text  = input.trim();
  const legal = getLegalMoves(state);
  const queenFirst = (moves: Move[]): Move | null => moves.find((m) => m.promotion === 'Q') ?? moves[0] ?? null;

  // UCI
  const uci = /^([a-h])([1-8])([a-h])([1-8])([qrbn]?)$/i.exec(text);
  if (uci != null) {
    const [, ff = '', fr = '', tf = '', tr = '', promo = ''] = uci;
    const found = legal.filter((m) =>
      m.from[0] === Number(fr) - 1 && m.from[1] === 'abcdefgh'.indexOf(ff.toLowerCase())
      && m.to[0] === Number(tr) - 1 && m.to[1] === 'abcdefgh'.indexOf(tf.toLowerCase()));
    if (promo !== '') return found.find((m) => m.promotion === promo.toUpperCase()) ?? null;
    return found.length > 1 && found.every((m) => m.promotion != null) ? queenFirst(found) : (found.length === 1 ? found[0] ?? null : null);
  }

  // SAN, comparando as formas normalizadas
  const wanted = normalizeMoveText(text);
  if (wanted === '') return null;
  const same = legal.filter((m) => normalizeMoveText(moveToSAN(state, m, legal)) === wanted);
  if (same.length === 1) return same[0] ?? null;
  if (same.length > 1) return null;

  // Promoção sem indicar a peça: `e8` ou `exd8` = dama
  const promotions = legal.filter((m) => m.promotion != null && normalizeMoveText(moveToSAN(state, m, legal)).replace(/(q|r|b|n)(?=$)/, '') === wanted);
  if (promotions.length > 0) return queenFirst(promotions);

  // Destino apenas (`e4`): vale se só uma jogada chega lá
  const dest = /^([a-h])([1-8])$/i.exec(text);
  if (dest != null) {
    const tf = 'abcdefgh'.indexOf((dest[1] ?? '').toLowerCase());
    const tr = Number(dest[2]) - 1;
    const candidates = legal.filter((m) => m.to[0] === tr && m.to[1] === tf);
    return candidates.length === 1 ? candidates[0] ?? null : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// FEN e perft
// ---------------------------------------------------------------------------

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Gera a FEN do estado. */
export function toFEN(state: ChessState): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '';
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = state.board[r]?.[f];
      if (p == null) { empty++; continue; }
      if (empty > 0) { row += String(empty); empty = 0; }
      row += p.color === 'w' ? p.type : p.type.toLowerCase();
    }
    rows.push(empty > 0 ? row + String(empty) : row);
  }
  const c = state.castling;
  const rights = orElse(`${c.wK ? 'K' : ''}${c.wQ ? 'Q' : ''}${c.bK ? 'k' : ''}${c.bQ ? 'q' : ''}`, '-');
  const ep = state.enPassant != null ? `${'abcdefgh'[state.enPassant[1]] ?? ''}${String(state.enPassant[0] + 1)}` : '-';
  return `${rows.join('/')} ${state.turn} ${rights} ${ep} ${String(state.halfmoves)} ${String(state.fullmoves)}`;
}

/** Lê uma FEN; devolve `null` se for inválida (peças, reis, campos ou casa de en passant). */
export function fromFEN(fen: string): ChessState | null {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) return null;
  const [placement = '', turn = '', rights = '', ep = '', half = '0', full = '1'] = parts;
  const ranks = placement.split('/');
  if (ranks.length !== 8 || (turn !== 'w' && turn !== 'b')) return null;

  const board: Board = Array.from({ length: 8 }, () => Array<Square>(8).fill(null));
  let kings = { w: 0, b: 0 };
  for (let i = 0; i < 8; i++) {
    const r = 7 - i;
    let f = 0;
    for (const ch of ranks[i] ?? '') {
      if (/[1-8]/.test(ch)) { f += Number(ch); continue; }
      const type = ch.toUpperCase();
      if (f > 7 || !'KQRBNP'.includes(type) || ch.length !== 1 || !/[a-zA-Z]/.test(ch)) return null;
      const color: Color = ch === type ? 'w' : 'b';
      board[r]![f] = { type: type as PieceType, color };
      if (type === 'K') kings = { ...kings, [color]: kings[color] + 1 };
      f++;
    }
    if (f !== 8) return null;
  }
  if (kings.w !== 1 || kings.b !== 1) return null;
  if (!/^(-|[KQkq]{1,4})$/.test(rights)) return null;

  let enPassant: [number, number] | null = null;
  if (ep !== '-') {
    const m = /^([a-h])([36])$/.exec(ep);
    if (m == null) return null;
    enPassant = [Number(m[2]) - 1, 'abcdefgh'.indexOf(m[1] ?? '')];
  }
  const halfmoves = Number(half);
  const fullmoves = Number(full);
  if (!Number.isInteger(halfmoves) || !Number.isInteger(fullmoves) || halfmoves < 0 || fullmoves < 1) return null;

  return {
    board, turn, enPassant, halfmoves, fullmoves,
    castling: { wK: rights.includes('K'), wQ: rights.includes('Q'), bK: rights.includes('k'), bQ: rights.includes('q') },
  };
}

/** Conta as sequências de jogadas legais até `depth` (usado para validar as regras). */
export function perft(state: ChessState, depth: number): number {
  if (depth === 0) return 1;
  const moves = getLegalMoves(state);
  if (depth === 1) return moves.length;
  let total = 0;
  for (const m of moves) total += perft(applyMove(state, m), depth - 1);
  return total;
}
