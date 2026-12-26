import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseFlags } from '../../src/utils/flag-parser.js';

describe('parseFlags', () => {
  it('separa flags, valores com espaços e argumentos soltos', () => {
    const out = parseFlags(['-circle', 'oi', '-text', 'olá', 'mundo', '-gray', '-custom', 'Pack|Autor'], ['-text', '-custom']);
    assert.deepEqual([...out.flags], ['-circle', '-gray']);
    assert.equal(out.values.get('-text'), 'olá mundo');
    assert.equal(out.values.get('-custom'), 'Pack|Autor');
    assert.deepEqual(out.rest, ['oi']);
  });

  it('normaliza apelidos e ignora maiúsculas', () => {
    const out = parseFlags(['-GRAY', '-legenda', 'x'], ['-text'], { '-gray': '-grayscale', '-legenda': '-text' });
    assert.ok(out.flags.has('-grayscale'));
    assert.equal(out.values.get('-text'), 'x');
  });

  it('trata números e hífens soltos como argumentos', () => {
    const out = parseFlags(['-5', '-', 'a-b', '-speed', '2'], ['-speed']);
    assert.deepEqual(out.rest, ['-5', '-', 'a-b']);
    assert.equal(out.values.get('-speed'), '2');
  });
});
