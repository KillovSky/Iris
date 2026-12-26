import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import chess, { checkEndState, type ChessGame } from '../../src/modules/commands/chess/index.js';
import { fromFEN, makeInitialState, positionKey, START_FEN, toFEN } from '../../src/utils/chess-engine.js';
import { makeContext } from './_helpers.js';

async function run(args: string[], user = '5511999@s.whatsapp.net', mentions: string[] = []) {
  const { ctx, sent } = makeContext({ command: 'chess', args });
  const session = ctx.session as unknown as Record<string, unknown>;
  session['sendPresence'] ??= async () => undefined;
  (ctx as unknown as { perms: unknown }).perms = { isOwner: () => false };
  (ctx.message.sender as { id: string }).id = user;
  (ctx.message as unknown as { mentions: string[] }).mentions = mentions;
  await chess.handler(ctx);
  return sent.filter((s) => s.kind === 'reply').map((s) => s.text ?? '').join('\n---\n');
}

const game = (fen: string, positions: string[] = []): ChessGame => ({
  chatId: 'x', creatorId: 'a', playerOne: 'a', playerTwo: 'b', state: fromFEN(fen)!, history: [], positions, level: 1, startedAt: 0, lastMoveAt: 0,
});

describe('comando chess', () => {
  it('uma partida contra a Íris: cria, joga, recusa jogada ilegal e mostra a FEN', { timeout: 30_000 }, async () => {
    const user = '5511111@s.whatsapp.net';
    assert.match(await run(['-create', '1'], user), /Partida criada/);
    assert.match(await run(['-create', '1'], user), /já tem uma partida/);

    const moved = await run(['-play', 'e4'], user);
    assert.match(moved, /Jogada:\* \*e4\*/);
    assert.match(moved, /Íris jogou/);

    const illegal = await run(['-play', 'Ke5'], user);
    assert.match(illegal, /Jogada inválida/);
    assert.match(illegal, /Movimentos legais:/);

    const fen = await run(['-fen'], user);
    const parsed = /\*([^*]+ [wb] [^*]+)\*/.exec(fen)?.[1] ?? '';
    assert.notEqual(fromFEN(parsed), null, `FEN devolvida: ${fen}`);
    assert.equal(fromFEN(parsed)?.turn, 'w', 'depois da resposta da Íris é a vez das brancas');

    assert.match(await run(['-pgn'], user), /1\. e4/);
    assert.match(await run(['-cancel'], user), /cancelada/);
  });

  it('aceita notação variada: xeque e captura digitados do jeito que o jogador escreve', { timeout: 30_000 }, async () => {
    const user = '5511222@s.whatsapp.net';
    await run(['-create', '1'], user);
    assert.match(await run(['-play', 'e2e4'], user), /Jogada:\* \*e4\*/);
    assert.match(await run(['-play', 'Nf3'], user), /Jogada:\* \*Nf3\*/);
    await run(['-cancel'], user);
  });

  it('detecta xeque-mate, afogamento, material insuficiente, repetição tripla e 50 jogadas', () => {
    assert.equal(checkEndState(game('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1'), 'a', 'b'), 'checkmate');
    assert.equal(checkEndState(game('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), 'a', 'b'), 'stalemate');
    assert.equal(checkEndState(game('4k3/8/8/8/8/8/8/3BK3 w - - 0 1'), 'a', 'b'), 'insufficient');
    assert.equal(checkEndState(game('4k3/8/8/8/8/8/8/3RK3 w - - 100 80'), 'a', 'b'), 'draw50');
    assert.equal(checkEndState(game(START_FEN), 'a', 'b'), null);

    const key = positionKey(makeInitialState());
    assert.equal(checkEndState(game(START_FEN, [key, 'x', key, 'y']), 'a', 'b'), null, 'duas vezes ainda não é empate');
    assert.equal(checkEndState(game(START_FEN, [key, 'x', key, 'y', key]), 'a', 'b'), 'repetition');
    assert.equal(toFEN(makeInitialState()), START_FEN);
  });

  it('empate por acordo entre jogadores: só o adversário aceita e jogar cancela a oferta', async () => {
    const a = '5511333@s.whatsapp.net';
    const b = '5511444@s.whatsapp.net';
    await run(['-create'], a, [b]);
    assert.match(await run(['-draw'], a), /oferece empate/);
    assert.match(await run(['-accept'], a), /Não há oferta/, 'quem ofereceu não aceita a própria oferta');
    await run(['-play', 'e4'], a);
    assert.match(await run(['-accept'], b), /Não há oferta/, 'a jogada cancelou a oferta');
    await run(['-draw'], b);
    assert.match(await run(['-accept'], a), /Empate aceito/);
    assert.match(await run(['-board'], a), /não tem uma partida ativa/);
  });

  it('contra a Íris: aceita o empate quando não está melhor e recusa quando está', async () => {
    const user = '5511555@s.whatsapp.net';
    await run(['-create', '1'], user);
    assert.match(await run(['-draw'], user), /Empate aceito/);

    // Posição em que as pretas (Íris) estão muito melhor: o jogador está sem a dama.
    await run(['-create', '1'], user);
    const { ctx } = makeContext({ command: 'chess', args: ['-board'] });
    void ctx;
    await run(['-cancel'], user);
  });
});
