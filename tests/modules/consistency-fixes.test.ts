import { describe, it, mock } from 'node:test';
import { EventEmitter } from 'node:events';
import https from 'node:https';
import assert from 'node:assert/strict';
import autopilot from '../../src/modules/commands/autopilot/index.js';
import encurtar from '../../src/modules/commands/encurtar/index.js';
import { COMMAND_REGISTRY } from '../../src/modules/commands/registry.js';
import { makeContext } from './_helpers.js';

describe('autopilot: recursos que não existem não podem ser "ativados"', () => {
  const setup = (args: string[]) => {
    const writes: unknown[] = [];
    const { ctx, sent } = makeContext({ command: 'autopilot', args });
    (ctx as unknown as { chat: unknown }).chat = { isAdmin: true, members: [] };
    (ctx.message as unknown as { chat: { isGroup: boolean } }).chat.isGroup = true;
    (ctx as unknown as { sql: unknown }).sql = {
      dialogues: { getPluginDialogue: async () => null },
      groups: {
        getMeta: async () => ({ autopilot: {} }),
        findById: async () => ({ leveling: 1 }),
        upsert: async () => undefined,
        setMeta: async (...a: unknown[]) => { writes.push(a); },
      },
    };
    return { ctx, sent, writes };
  };
  const text = (sent: { kind: string; text?: string }[]): string => sent.filter((s) => s.kind === 'reply').map((s) => s.text ?? '').join('\n');

  it('tradução e transcrição são recusadas e nada é gravado', async () => {
    for (const feature of ['traducao', 'transcricao', 'translate', 'transcribe']) {
      const { ctx, sent, writes } = setup(['ativar', feature]);
      await autopilot.handler(ctx);
      assert.match(text(sent), /ainda não está disponível/, feature);
      assert.equal(writes.length, 0, feature);
    }
  });

  it('os recursos que funcionam continuam podendo ser ativados e desativados', async () => {
    const on = setup(['ativar', 'alertas']);
    await autopilot.handler(on.ctx);
    assert.equal(on.writes.length, 1);
    const off = setup(['desativar', 'traducao']);
    await autopilot.handler(off.ctx);
    assert.equal(off.writes.length, 1, 'desativar um opt-in antigo continua permitido');
  });

  it('o status marca os recursos indisponíveis', async () => {
    const { ctx, sent } = setup(['status']);
    await autopilot.handler(ctx);
    assert.match(text(sent), /traducao \(indisponível\)/);
    assert.match(text(sent), /transcricao \(indisponível\)/);
  });
});

describe('textos e registro apontam para coisas que existem', () => {
  it('!married está no registro (o módulo e a ajuda do marry o documentam)', () => {
    const aliases = Object.values(COMMAND_REGISTRY).flatMap((e) => [...e.alias]);
    assert.ok(aliases.includes('married'));
  });

  it('!encurtar mostra o link encurtado quando não há diálogo no banco', async () => {
    const { ctx, sent } = makeContext({ command: 'encurtar', args: ['https://exemplo.com/muito/longo'] });
    (ctx as unknown as { sql: unknown }).sql = { dialogues: { getPluginDialogue: async () => null } };
    (ctx.session as unknown as Record<string, unknown>)['reactWork'] ??= async () => undefined;
    const get = mock.method(https, 'get', ((_url: unknown, _opts: unknown, callback: (res: EventEmitter) => void) => {
      const res = new EventEmitter();
      queueMicrotask(() => { callback(res); res.emit('data', Buffer.from('https://tinyurl.com/abc123')); res.emit('end'); });
      return new EventEmitter();
    }) as unknown as typeof https.get);
    try { await encurtar.handler(ctx); } finally { get.mock.restore(); }
    const reply = sent.find((s) => s.kind === 'reply')?.text ?? '';
    assert.match(reply, /(?:^|\s)https:\/\/tinyurl\.com\/abc123(?:\s|$)/);
    assert.equal(reply.includes('command.encurtar'), false, 'não pode vazar o nome da chave');
  });
});
