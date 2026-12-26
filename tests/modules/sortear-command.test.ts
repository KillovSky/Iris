import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sortear from '../../src/modules/commands/sortear/index.js';
import { makeContext } from './_helpers.js';

const MEMBERS = Array.from({ length: 9 }, (_v, i) => `5511${String(i).padStart(8, '0')}@s.whatsapp.net`);

const run = async (args: string[], mentions: string[] = []): Promise<string> => {
  const { ctx, sent } = makeContext({ args, command: 'sortear' });
  (ctx.message as unknown as { mentions: string[] }).mentions = mentions;
  (ctx as unknown as { chat: unknown }).chat = { members: MEMBERS };
  (ctx.session as unknown as { sendText: (c: string, t: string) => Promise<string> }).sendText =
    async (_c, text) => { sent.push({ kind: 'reply', text }); return 'id'; };
  await sortear.handler(ctx);
  return sent.find((s) => s.kind === 'reply')?.text ?? '';
};

describe('comando sortear', () => {
  it('sorteia 1 item, e itens com vírgula podem ter várias palavras', async () => {
    const text = await run(['pizza', 'grande,', 'sushi,', 'burger']);
    assert.match(text, /Opções: pizza grande, sushi, burger/);
    assert.match(text, /Vencedor: (pizza grande|sushi|burger)/);
  });

  it('-n sorteia vários itens diferentes', async () => {
    const text = await run(['-n', '3', 'A,', 'B,', 'C,', 'D,', 'E']);
    const lines = text.split('\n').filter((l) => /^\d\. /.test(l));
    assert.equal(lines.length, 3);
    assert.equal(new Set(lines.map((l) => l.slice(3))).size, 3);
  });

  it('-ordem lista todos os itens', async () => {
    const text = await run(['-ordem', 'A,', 'B,', 'C']);
    assert.equal(text.split('\n').filter((l) => /^\d\. /.test(l)).length, 3);
  });

  it('números continuam valendo como quantidade de membros', async () => {
    const text = await run(['4']);
    assert.match(text, /Sorteio de 4 membros/);
    assert.equal(text.split('\n').filter((l) => /^\d\. @/.test(l)).length, 4);
  });

  it('divide os membros em times', async () => {
    const text = await run(['-times', '2']);
    assert.match(text, /2 times\* \(9 participantes\)/);
    assert.equal((text.match(/• @/g) ?? []).length, 9);
    assert.match(await run(['-times', '2', 'A,', 'B,', 'C', '-times', '9']), /pelo menos/);
  });

  it('sem itens e fora de grupo avisa', async () => {
    const { ctx, sent } = makeContext({ args: [], command: 'sortear' });
    (ctx.message as unknown as { chat: { isGroup: boolean } }).chat.isGroup = false;
    await sortear.handler(ctx);
    assert.ok(sent.some((s) => s.kind === 'reply'));
  });
});
