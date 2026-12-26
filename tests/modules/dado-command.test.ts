import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import dado from '../../src/modules/commands/dado/index.js';
import { makeContext } from './_helpers.js';

const run = async (args: string[], command = 'dado'): Promise<string> => {
  const { ctx, sent } = makeContext({ args, command });
  (ctx as unknown as { sql: unknown }).sql = { dialogues: { getPluginDialogue: async () => null }, users: { getMeta: async () => ({}) } };
  await dado.handler(ctx);
  return sent.find((s) => s.kind === 'reply')?.text ?? '';
};

describe('comando dado', () => {
  it('mantém o formato clássico nos casos simples', async () => {
    const text = await run(['2d6+3']);
    assert.match(text, /🎲 \*2d6\+3\*/);
    assert.match(text, /D1: \*\d\*/);
    assert.match(text, /Total: \d+/);
    assert.match(await run([]), /🎲 \*1d6\*/);
    assert.match(await run(['20']), /🎲 \*1d20\*/);
    assert.match(await run([], 'd12'), /🎲 \*1d12\*/);
  });

  it('manter os maiores risca os descartados', async () => {
    const text = await run(['4d6kh3']);
    assert.match(text, /🎲 \*4d6kh3\*/);
    assert.equal((text.match(/~\d~/g) ?? []).length, 1);
  });

  it('vantagem e desvantagem rolam 2d20', async () => {
    assert.match(await run(['adv', '+5']), /2d20kh1\+5\* · vantagem/);
    assert.match(await run(['dis'], 'd20'), /2d20kl1\* · desvantagem/);
    assert.match(await run(['adv', '2d6']), /valem para um d20/);
  });

  it('repete a rolagem', async () => {
    const text = await run(['3x', '1d20']);
    assert.match(text, /×3/);
    assert.equal((text.match(/^\d\) /gm) ?? []).length, 3);
  });

  it('entrada inválida mostra a ajuda', async () => {
    const text = await run(['banana']);
    assert.match(text, /Não entendi/);
    assert.match(text, /Dado — Ajuda/);
  });
});
