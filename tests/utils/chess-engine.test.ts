import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMove, fromFEN, getBestMove, getLegalMoves, isCheckmate, isInsufficientMaterial, levelProfile, moveToSAN, parseMove,
  perft, positionKey, START_FEN, toFEN, type ChessState,
} from '../../src/utils/chess-engine.js';

const state = (fen: string): ChessState => {
  const s = fromFEN(fen);
  assert.ok(s != null, `FEN inválida: ${fen}`);
  return s;
};
const uci = (m: { from: number[]; to: number[] }): string => `${'abcdefgh'[m.from[1] ?? 0] ?? ''}${String((m.from[0] ?? 0) + 1)}${'abcdefgh'[m.to[1] ?? 0] ?? ''}${String((m.to[0] ?? 0) + 1)}`;
const play = (s: ChessState, text: string): ChessState => {
  const move = parseMove(text, s);
  assert.ok(move != null, `jogada recusada: ${text} em ${toFEN(s)}`);
  return applyMove(s, move);
};

describe('chess-engine: regras (perft)', () => {
  // Valores de referência publicados para estas posições.
  const cases: [string, string, number[]][] = [
    ['inicial', START_FEN, [20, 400, 8902]],
    ['kiwipete (roques, en passant, xeques)', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
    ['finais com en passant', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
    ['promoções e xeques', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
    ['promoção com captura', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
    ['meio-jogo', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890]],
  ];
  for (const [name, fen, expected] of cases) {
    it(`perft: ${name}`, { timeout: 120_000 }, () => {
      const s = state(fen);
      assert.deepEqual(expected.map((_n, i) => perft(s, i + 1)), expected);
    });
  }
});

describe('chess-engine: roque e relógio', () => {
  it('não roca em xeque, atravessando casa atacada nem sem a torre', () => {
    const castles = (fen: string): string[] => getLegalMoves(state(fen)).filter((m) => uci(m) === 'e1g1' || uci(m) === 'e1c1').map(uci);
    assert.deepEqual(castles('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1'), ['e1g1', 'e1c1']);
    assert.deepEqual(castles('4k3/8/8/8/4r3/8/8/R3K2R w KQ - 0 1'), [], 'em xeque');
    assert.deepEqual(castles('4k3/8/8/8/5r2/8/8/R3K2R w KQ - 0 1'), ['e1c1'], 'f1 atacada impede o lado do rei');
    assert.deepEqual(castles('4k3/8/8/8/3r4/8/8/R3K2R w KQ - 0 1'), ['e1g1'], 'd1 atacada impede o lado da dama');
    assert.deepEqual(castles('4k3/8/8/8/8/8/8/4K2R w KQ - 0 1'), ['e1g1'], 'sem torre a1 não há roque grande');
  });

  it('os direitos de roque acompanham o que aconteceu com as torres', () => {
    const rights = (s: ChessState): string => toFEN(s).split(' ')[2] ?? '';
    const both = state('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    assert.equal(rights(play(both, 'h1h2')), 'Qkq', 'a torre do lado do rei saiu');
    assert.equal(rights(play(both, 'a1a2')), 'Kkq', 'a torre do lado da dama saiu');
    assert.equal(rights(play(both, 'e1e2')), 'kq', 'o rei se moveu');
    assert.equal(rights(play(both, 'a1a8')), 'Kk', 'capturar a torre de a8 tira o direito q de quem a perdeu (e a1 saiu)');
    assert.equal(rights(play(both, 'h1h8')), 'Qq', 'capturar a torre de h8 tira o direito k');
  });

  it('uma torre fora da casa inicial não mexe nos direitos (levantar e mover a torre de h1)', () => {
    const rights = (s: ChessState): string => toFEN(s).split(' ')[2] ?? '';
    let s = state('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    s = play(s, 'h1h4');
    s = play(s, 'e8e7');
    assert.equal(rights(s), 'Q');
    s = play(s, 'h4a4');                         // passa pela coluna a, mas não saiu de a1
    assert.equal(rights(s), 'Q', 'a torre de a1 continua lá, o direito Q fica');
    s = play(play(s, 'e7e6'), 'a4a5');
    assert.equal(rights(s), 'Q');
    assert.ok(getLegalMoves(play(s, 'e6e7')).some((m) => uci(m) === 'e1c1'), 'ainda pode roncar grande');
  });

  it('o relógio das 50 jogadas zera com peão, captura e en passant', () => {
    const base = state('4k3/8/8/3pP3/8/8/8/R3K2R w KQ d6 7 20');
    assert.equal(applyMove(base, parseMove('Rb1', base)!).halfmoves, 8);
    assert.equal(applyMove(base, parseMove('e6', base)!).halfmoves, 0);
    assert.equal(applyMove(base, parseMove('exd6', base)!).halfmoves, 0, 'en passant');
    const capture = state('4k3/8/8/8/8/n7/8/R3K3 w Q - 9 30');
    assert.equal(applyMove(capture, parseMove('Rxa3', capture)!).halfmoves, 0);
  });
});

describe('chess-engine: FEN', () => {
  it('lê e escreve sem perder informação', () => {
    for (const fen of [START_FEN, 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', '8/8/8/3pP3/8/8/8/k6K w - d6 0 3']) {
      assert.equal(toFEN(state(fen)), fen);
    }
  });

  it('recusa FEN inválida', () => {
    for (const bad of ['', 'foo', '8/8/8/8/8/8/8 w - - 0 1', START_FEN.replace('w', 'x'), '4k3/8/8/8/8/8/8/8 w - - 0 1', 'rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      START_FEN.replace('KQkq', 'KQxq'), START_FEN.replace(' - 0 1', ' e5 0 1'), START_FEN.replace(' 0 1', ' -1 1')]) {
      assert.equal(fromFEN(bad), null, bad);
    }
  });
});

describe('chess-engine: notação', () => {
  const sansOf = (fen: string): string[] => { const s = state(fen); return getLegalMoves(s).map((m) => moveToSAN(s, m)); };

  it('SAN desambigua, marca captura, promoção, xeque e mate', () => {
    assert.deepEqual(sansOf('4k3/8/8/8/8/1N3N2/8/4K3 w - - 0 1').filter((x) => x.startsWith('N') && x.endsWith('d2')).sort(), ['Nbd2', 'Nfd2']);
    assert.deepEqual(sansOf('4k3/8/8/8/R7/8/8/R3K3 w - - 0 1').filter((x) => x.endsWith('a2')).sort(), ['R1a2', 'R4a2'], 'mesma coluna: pela fileira');
    assert.deepEqual(sansOf('4k3/P7/8/8/8/8/8/4K3 w - - 0 1').filter((x) => x.startsWith('a8')), ['a8=Q+', 'a8=R+', 'a8=B', 'a8=N']);
    assert.ok(sansOf('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4').includes('Qxf7#'));
    assert.deepEqual(sansOf('4k3/8/8/8/8/8/8/R3K3 w - - 0 1').filter((x) => x.includes('a8')), ['Ra8+']);
    assert.deepEqual(sansOf('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1').filter((x) => x.startsWith('O') || x.includes('x')).sort(), ['O-O', 'O-O-O', 'Rxa8+', 'Rxh8+']);
    assert.deepEqual(sansOf('4k3/8/8/3pP3/8/8/8/R3K2R w KQ d6 7 20').filter((x) => /d6|e6/.test(x)).sort(), ['e6', 'exd6']);
  });

  it('lê jogadas em vários formatos', () => {
    const s = state('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const to = (text: string): string | null => { const m = parseMove(text, s); return m == null ? null : uci(m); };
    for (const text of ['Rxa8+', 'Rxa8', 'rxa8', 'Ra8', 'ra8+']) assert.equal(to(text), 'a1a8', text);
    for (const text of ['O-O', '0-0', 'o-o', 'e1g1', 'O-O+']) assert.equal(to(text), 'e1g1', text);
    for (const text of ['O-O-O', '0-0-0', 'e1c1']) assert.equal(to(text), 'e1c1', text);
    assert.equal(to('Rh2'), 'h1h2');
    for (const bad of ['Nf3', 'xyz', '', 'Rxa9', 'e5e5']) assert.equal(to(bad), null, bad);

    const pawns = state('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
    assert.equal(uci(parseMove('exd6', pawns)!), 'e5d6', 'en passant');
    assert.equal(uci(parseMove('e6', pawns)!), 'e5e6');
  });

  it('distingue o bispo do peão da coluna b e recusa jogada ambígua', () => {
    const mixed = state('4k3/8/8/8/8/2p2B2/1P6/4K3 w - - 0 1');
    assert.equal(uci(parseMove('bxc3', mixed)!), 'b2c3', 'peão da coluna b');
    assert.equal(parseMove('Bxc3', mixed), null, 'o bispo de f3 não chega em c3');
    const bishop = state('4k3/8/8/8/8/2p5/1P1B4/4K3 w - - 0 1');
    assert.equal(uci(parseMove('Bxc3', bishop)!), 'd2c3', 'B maiúsculo é o bispo');
    assert.equal(uci(parseMove('bxc3', bishop)!), 'b2c3', 'b minúsculo é o peão');
    const two = state('4k3/8/8/8/8/1N3N2/8/4K3 w - - 0 1');
    assert.equal(parseMove('Nd2', two), null, 'dois cavalos chegam a d2');
    assert.equal(uci(parseMove('Nbd2', two)!), 'b3d2');
    assert.equal(uci(parseMove('nfd2', two)!), 'f3d2', 'n minúsculo vale como cavalo');
  });

  it('promoção sem indicar a peça vira dama; com a peça respeita o pedido', () => {
    const s = state('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    assert.equal(parseMove('a8', s)?.promotion, 'Q');
    assert.equal(parseMove('a7a8', s)?.promotion, 'Q');
    assert.equal(parseMove('a8=N', s)?.promotion, 'N');
    assert.equal(parseMove('a7a8r', s)?.promotion, 'R');
    assert.equal(parseMove('a8Q', s)?.promotion, 'Q');
  });
});

describe('chess-engine: empates', () => {
  it('material insuficiente', () => {
    for (const fen of ['4k3/8/8/8/8/8/8/4K3 w - - 0 1', '4k3/8/8/8/8/8/8/3BK3 w - - 0 1', '4k3/8/8/8/8/8/8/3NK3 w - - 0 1', '2b1k3/8/8/8/8/8/8/3BK3 w - - 0 1']) {
      assert.equal(isInsufficientMaterial(state(fen)), true, fen);
    }
    for (const fen of ['4k3/8/8/8/8/8/P7/4K3 w - - 0 1', '4k3/8/8/8/8/8/8/3RK3 w - - 0 1', '4k3/8/8/8/8/8/8/2NNK3 w - - 0 1', '5b2/4k3/8/8/8/8/8/3BK3 w - - 0 1']) {
      assert.equal(isInsufficientMaterial(state(fen)), false, fen);
    }
  });

  it('a chave de posição ignora os contadores e muda com a vez e os direitos', () => {
    assert.equal(positionKey(state('4k3/8/8/8/8/8/8/4K3 w - - 5 9')), positionKey(state('4k3/8/8/8/8/8/8/4K3 w - - 0 1')));
    assert.notEqual(positionKey(state('4k3/8/8/8/8/8/8/4K3 w - - 0 1')), positionKey(state('4k3/8/8/8/8/8/8/4K3 b - - 0 1')));
    assert.notEqual(positionKey(state('4k3/8/8/8/8/8/8/R3K3 w Q - 0 1')), positionKey(state('4k3/8/8/8/8/8/8/R3K3 w - - 0 1')));
  });
});

describe('chess-engine: IA', () => {
  const mate1 = state('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');

  it('dá mate em 1 e captura peça de graça em todos os níveis', { timeout: 60_000 }, () => {
    const hanging = state('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1');
    for (const level of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      assert.equal(isCheckmate(applyMove(mate1, getBestMove(mate1, level, { random: () => 0.5 })!)), true, `mate nível ${String(level)}`);
      assert.equal(uci(getBestMove(hanging, level, { random: () => 0.5 })!), 'd1d5', `dama nível ${String(level)}`);
    }
  });

  it('não deixa a dama ser capturada de graça', { timeout: 30_000 }, () => {
    const s = state('4k3/8/8/3p4/4Q3/8/8/4K3 w - - 0 1');
    const move = getBestMove(s, 6)!;
    const after = applyMove(s, move);
    const recapture = getLegalMoves(after).some((m) => after.board[m.to[0]]?.[m.to[1]]?.type === 'Q');
    assert.equal(recapture, false);
  });

  it('respeita o limite de tempo, mesmo no nível máximo', { timeout: 30_000 }, () => {
    const complex = state('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
    const t0 = Date.now();
    const move = getBestMove(complex, 10);
    const elapsed = Date.now() - t0;
    assert.ok(move != null);
    assert.ok(elapsed < levelProfile(10).timeMs + 1_500, `levou ${String(elapsed)} ms`);
  });

  it('com uma única jogada legal devolve na hora; sem jogada legal devolve null', () => {
    assert.deepEqual(getLegalMoves(state('k7/8/1K6/8/8/8/8/7R b - - 0 1')).map(uci), ['a8b8']);
    const t0 = Date.now();
    assert.equal(uci(getBestMove(state('k7/8/1K6/8/8/8/8/7R b - - 0 1'), 10)!), 'a8b8');
    assert.ok(Date.now() - t0 < 100);
    assert.equal(getBestMove(state('k7/2Q5/1K6/8/8/8/8/8 b - - 0 1'), 5), null, 'afogado');
  });

  it('os níveis baixos podem errar de propósito, os altos não', () => {
    const s = state(START_FEN);
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) seen.add(uci(getBestMove(s, 1, { random: () => i / 30 })!));
    assert.ok(seen.size > 3, `nível 1 jogou ${String(seen.size)} jogadas diferentes`);
    const high = new Set<string>();
    for (let i = 0; i < 4; i++) high.add(uci(getBestMove(s, 6, { random: () => i / 4 })!));
    assert.equal(high.size, 1, 'nível 6 não usa o acaso');
  });
});
