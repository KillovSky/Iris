import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DialoguePlugin } from '../../src/plugins/dialogue/index.js';
import type { PluginContext } from '../../src/contracts/plugin.js';

function build(config: Record<string, unknown>, answer: string | null) {
  const queries: string[] = [];
  const replies: string[] = [];
  const emitted: string[] = [];
  const handlers: ((e: unknown) => void)[] = [];
  const row = answer == null ? null : { id: 1, response: answer };
  const repo = {
    execute: async () => undefined,
    queryOne: async () => ({ n: 1 }),          // banco "já semeado": nada é inserido
    transaction: async () => undefined,
    findResponse: async (text: string) => { queries.push(text); return row; },
    findFts: async () => null,
    incrementUses: async () => undefined,
  };
  const ctx = {
    config, rootPath: process.cwd(),
    services: { get: (id: string) => (id === 'iris/sql' ? { dialogues: repo } : { reply: async (_m: unknown, text: string) => { replies.push(text); return 'id'; } }) },
    eventBus: { emit: async (e: { type: string }) => { emitted.push(e.type); }, on: (_t: string, h: (e: unknown) => void) => { handlers.push(h); return { unsubscribe: () => undefined }; } },
    logger: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    i18n: { t: (k: string) => k },
  } as unknown as PluginContext;
  const send = async (body: string, extra: Record<string, unknown> = {}): Promise<void> => {
    for (const h of handlers) {
      h({ type: 'message:received', timestamp: Date.now(), message: { body, prefix: '!', isBot: false, chat: { id: 'c@s.whatsapp.net', isGroup: false }, sender: { id: 'u@s.whatsapp.net', displayName: 'Ana' }, ...extra } });
    }
    await new Promise((resolve) => { setTimeout(resolve, 10); });
  };
  return { ctx, send, queries, replies, emitted };
}

describe('dialogue: conversa automática só quando ligada', () => {
  it('por padrão não consulta o banco nem responde a nada', async () => {
    const t = build({}, 'Oi, {{name}}!');
    const plugin = new DialoguePlugin();
    await plugin.init(t.ctx); await plugin.start(t.ctx);
    await t.send('oi tudo bem');
    assert.deepEqual([t.queries.length, t.replies.length, t.emitted.length], [0, 0, 0]);
  });

  it('com autoRespond responde no privado, usa o nome e ignora comandos e bots', async () => {
    const t = build({ autoRespond: true }, 'Oi, {{name}}!');
    const plugin = new DialoguePlugin();
    await plugin.init(t.ctx); await plugin.start(t.ctx);
    await t.send('oi tudo bem');
    assert.deepEqual(t.replies, ['Oi, Ana!']);
    assert.ok(t.emitted.includes('dialogue:respond'));

    await t.send('!ping');                          // comando
    await t.send('oi', { isBot: true });            // outro bot / a própria Íris
    await t.send('   ');                            // vazio
    assert.equal(t.replies.length, 1);
  });

  it('em grupo respeita respondInGroups e a taxa de resposta', async () => {
    const group = { chat: { id: 'g@g.us', isGroup: true } };
    const off = build({ autoRespond: true, respondInGroups: false }, 'oi');
    const p1 = new DialoguePlugin(); await p1.init(off.ctx); await p1.start(off.ctx);
    await off.send('oi pessoal', group);
    assert.equal(off.replies.length, 0);

    const never = build({ autoRespond: true, groupResponseRate: 0 }, 'oi');
    const p2 = new DialoguePlugin(); await p2.init(never.ctx); await p2.start(never.ctx);
    for (let i = 0; i < 20; i++) await never.send('oi pessoal', group);
    assert.equal(never.replies.length, 0);

    const always = build({ autoRespond: true, groupResponseRate: 1 }, 'oi');
    const p3 = new DialoguePlugin(); await p3.init(always.ctx); await p3.start(always.ctx);
    await always.send('oi pessoal', group);
    assert.equal(always.replies.length, 1);
  });

  it('falha ao enviar não derruba o plugin', async () => {
    const t = build({ autoRespond: true }, 'oi');
    (t.ctx.services as unknown as { get: (id: string) => unknown }).get = (id: string) => (id === 'iris/sql' ? { dialogues: { execute: async () => undefined, queryOne: async () => ({ n: 1 }), transaction: async () => undefined, findResponse: async () => ({ id: 1, response: 'oi' }), findFts: async () => null, incrementUses: async () => undefined } } : { reply: async () => { throw new Error('offline'); } });
    const plugin = new DialoguePlugin();
    await plugin.init(t.ctx); await plugin.start(t.ctx);
    await t.send('oi tudo bem');
    assert.ok(t.emitted.includes('dialogue:respond'));
  });
});
