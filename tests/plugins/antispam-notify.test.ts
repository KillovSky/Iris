import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEM_STREAMS, CepEngine } from '../../src/cep/engine/cep-engine.js';
import { AntispamPlugin } from '../../src/plugins/antispam/index.js';
import type { PluginContext } from '../../src/contracts/plugin.js';
import { makeContext } from '../modules/_helpers.js';

const USER  = '5511900000001@s.whatsapp.net';
const GROUP = '120363000000000001@g.us';

function build(session: Record<string, unknown>, config: Record<string, unknown>) {
  const engine = new CepEngine();
  const removed: string[] = [];
  const banned: string[] = [];
  const services: Record<string, unknown> = {
    'iris/cep': { engine },
    'iris/sql': { groups: { findById: async () => ({ antispam: 1 }) }, users: { update: async (id: string) => { banned.push(id); } } },
    'iris/permissions': { hasLevel: async () => false, invalidate: () => undefined },
    'iris/session': { updateParticipants: async (_c: string, ids: string[]) => { removed.push(...ids); }, ...session },
    'iris/indexer': {},
  };
  const logs: string[] = [];
  const base = makeContext({ args: [] }).ctx;
  const ctx = {
    config, i18n: base.i18n, rootPath: process.cwd(),
    services: { get: (id: string) => services[id] },
    eventBus: { emit: async () => undefined, on: () => ({ unsubscribe: () => undefined }) },
    logger: { debug: () => undefined, info: () => undefined, warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m) },
  } as unknown as PluginContext;
  const feed = async (): Promise<void> => {
    await engine.getStream(SYSTEM_STREAMS.MESSAGES).emit({
      type: 'message:received', timestamp: Date.now(),
      message: { sender: { id: USER }, chat: { id: GROUP, isGroup: true } },
    } as never);
    await new Promise((resolve) => { setTimeout(resolve, 15); });
  };
  return { ctx, feed, removed, banned, logs };
}

describe('antispam: o usuário é avisado e depois banido com mensagem', () => {
  it('avisa a cada detecção e avisa do banimento ao atingir o limite', async () => {
    const sent: { chat: string; text: string; mentions: string[] }[] = [];
    const t = build(
      { sendText: async (chat: string, text: string, opts?: { mentions?: string[] }) => { sent.push({ chat, text, mentions: opts?.mentions ?? [] }); return 'id'; } },
      { maxMessages: 2, windowMs: 5_000, action: 'warn', warnBeforeBan: 2 },
    );
    const plugin = new AntispamPlugin();
    await plugin.init(t.ctx);
    await plugin.start(t.ctx);
    for (let i = 0; i < 3; i++) await t.feed();      // 3 > limite de 2: primeiro aviso
    assert.equal(sent.length, 1);
    assert.match(sent[0]?.text ?? '', /^@5511900000001 ⚠️ Spam detectado! Aviso 1\/2\./);
    assert.deepEqual(sent[0]?.mentions, [USER]);
    assert.equal(sent[0]?.chat, GROUP);

    await t.feed();                                   // segunda detecção = limite: banimento
    assert.equal(sent.length, 2);
    assert.match(sent[1]?.text ?? '', /Você foi banido/);
    assert.deepEqual(t.banned, [USER]);
    assert.deepEqual(t.removed, [USER]);
    await plugin.stop(t.ctx);
  });

  it('falha ao enviar o aviso não impede o banimento', async () => {
    const t = build({ sendText: async () => { throw new Error('sem conexão'); } }, { maxMessages: 1, windowMs: 5_000, action: 'ban' });
    const plugin = new AntispamPlugin();
    await plugin.init(t.ctx);
    await plugin.start(t.ctx);
    await t.feed(); await t.feed();
    assert.deepEqual(t.banned, [USER]);
    assert.ok(t.logs.some((l) => /não consegui enviar o aviso/.test(l)));
    await plugin.stop(t.ctx);
  });
});
