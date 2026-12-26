import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeTeams, parseItems, pick, shuffle } from '../../src/utils/draw.js';

describe('draw', () => {
  it('lê itens com vírgula, linhas ou espaços', () => {
    assert.deepEqual(parseItems('pizza grande, sushi ,  burger'), ['pizza grande', 'sushi', 'burger']);
    assert.deepEqual(parseItems('A B C'), ['A', 'B', 'C']);
    assert.deepEqual(parseItems('um\ndois\n\ntrês'), ['um', 'dois', 'três']);
    assert.deepEqual(parseItems('   '), []);
  });

  it('embaralha e sorteia sem repetir nem perder itens', () => {
    const items = Array.from({ length: 30 }, (_v, i) => i);
    const mixed = shuffle(items);
    assert.deepEqual([...mixed].sort((a, b) => a - b), items);
    const picked = pick(items, 10);
    assert.equal(new Set(picked).size, 10);
    assert.equal(pick(items, 99).length, 30);
  });

  it('forma times equilibrados que cobrem todos', () => {
    const teams = makeTeams(Array.from({ length: 11 }, (_v, i) => i), 3);
    assert.deepEqual(teams.map((t) => t.length).sort(), [3, 4, 4]);
    assert.equal(new Set(teams.flat()).size, 11);
  });

  it('com um gerador fixo o resultado é reproduzível', () => {
    const seq = [0.1, 0.9, 0.5, 0.3];
    let i = 0;
    const a = shuffle([1, 2, 3, 4, 5], () => seq[i++ % seq.length] ?? 0);
    i = 0;
    const b = shuffle([1, 2, 3, 4, 5], () => seq[i++ % seq.length] ?? 0);
    assert.deepEqual(a, b);
  });
});
