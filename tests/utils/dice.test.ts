import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { describeExpression, parseDiceExpression, rollExpression } from '../../src/utils/dice.js';

/** Gerador que devolve os valores dados (já na faixa 0..1 de faces fixas). */
const fixed = (faces: number[], sides: number) => {
  let i = 0;
  return (): number => ((faces[i++ % faces.length] ?? 1) - 0.5) / sides;
};

describe('dice', () => {
  it('lê expressões simples e compostas', () => {
    assert.deepEqual(parseDiceExpression('20'), { terms: [{ sign: 1, dice: 1, sides: 20 }], modifier: 0 });
    assert.equal(describeExpression(parseDiceExpression('D20 + 5') ?? { terms: [], modifier: 0 }), '1d20+5');
    assert.equal(describeExpression(parseDiceExpression('2d8+1d4-1') ?? { terms: [], modifier: 0 }), '2d8+1d4-1');
    assert.equal(describeExpression(parseDiceExpression('4d6kh3') ?? { terms: [], modifier: 0 }), '4d6kh3');
    assert.equal(describeExpression(parseDiceExpression('4d6dl1') ?? { terms: [], modifier: 0 }), '4d6kh3');
    assert.equal(describeExpression(parseDiceExpression('2d20dh1') ?? { terms: [], modifier: 0 }), '2d20kl1');
  });

  it('recusa o que não é expressão ou passa dos limites', () => {
    for (const bad of ['', 'abc', '2d', '2d6++3', '2d6 3', '0d6', '1d1', '101d6', '4d6kh5', '4d6dl4', '1d99999']) {
      assert.equal(parseDiceExpression(bad), null, bad);
    }
    assert.notEqual(parseDiceExpression('4d6kh4'), null);
  });

  it('mantém os maiores, os menores e soma o modificador', () => {
    const high = rollExpression(parseDiceExpression('4d6kh3+2')!, fixed([6, 1, 4, 3], 6));
    assert.deepEqual(high.terms[0]?.kept, [true, false, true, true]);
    assert.equal(high.total, 6 + 4 + 3 + 2);
    const low = rollExpression(parseDiceExpression('2d20kl1')!, fixed([17, 4], 20));
    assert.equal(low.total, 4);
  });

  it('subtrai termos com sinal negativo', () => {
    let i = 0;
    const sequence = [0.75, 0.75, 0.5];      // d6 → 5, d6 → 5, d4 → 3
    const out = rollExpression(parseDiceExpression('2d6-1d4-1')!, () => sequence[i++] ?? 0);
    assert.equal(out.total, 10 - 3 - 1);
  });

  it('as faces ficam dentro do intervalo', () => {
    const out = rollExpression(parseDiceExpression('100d6')!);
    assert.ok(out.terms[0]?.rolls.every((v) => v >= 1 && v <= 6));
  });
});
