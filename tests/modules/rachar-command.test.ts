import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { handler, splitCents } from '../../src/modules/commands/rachar/index.js';
import { makeContext } from './_helpers.js';

const run = async (args: string[], mentions: string[] = []) => {
  const { ctx, sent } = makeContext({ args, command: 'rachar' });
  (ctx.message as unknown as { mentions: string[] }).mentions = mentions;
  (ctx.session as unknown as { replyWithMentions: (m: unknown, t: string, who: string[]) => Promise<void> }).replyWithMentions =
    async (_m, text, who) => { sent.push({ kind: 'reply', text: `${text}\n#${String(who.length)}` }); };
  await handler(ctx);
  return sent.find((s) => s.kind === 'reply')?.text ?? '';
};

describe('comando rachar', () => {
  it('os centavos sempre fecham com o total', () => {
    assert.deepEqual(splitCents(10000, 3), [3334, 3333, 3333]);
    assert.equal(splitCents(9999, 7).reduce((a, b) => a + b, 0), 9999);
    assert.deepEqual(splitCents(9000, 3), [3000, 3000, 3000]);
  });

  it('divide entre quem chamou e os mencionados', async () => {
    const text = await run(['90', '@a', '@b'], ['111@s.whatsapp.net', '222@s.whatsapp.net']);
    assert.match(text, /Total: R\$ 90,00 entre 3 pessoa/);
    assert.match(text, /Cada um paga: \*R\$ 30,00\*/);
    assert.ok(text.endsWith('#3'));
  });

  it('-pessoas divide sem marcar ninguém e avisa dos centavos', async () => {
    const text = await run(['100', '-pessoas', '3']);
    assert.match(text, /entre 3 pessoa/);
    assert.match(text, /R\$ 33,34/);
    assert.match(text, /centavos/);
  });

  it('-gorjeta soma a porcentagem antes de dividir', async () => {
    const text = await run(['200', '-gorjeta', '10', '-pessoas', '4']);
    assert.match(text, /Total: R\$ 220,00/);
    assert.match(text, /gorjeta de 10%/);
    assert.match(text, /Cada um paga: \*R\$ 55,00\*/);
  });

  it('-semeu tira quem chamou; sem ninguém pede os participantes', async () => {
    assert.match(await run(['60', '-semeu', '@a', '@b'], ['111@s.whatsapp.net', '222@s.whatsapp.net']), /entre 2 pessoa/);
    assert.match(await run(['60', '-semeu']), /Marque quem vai dividir/);
    assert.match(await run(['abc']), /rachar/);
  });
});
