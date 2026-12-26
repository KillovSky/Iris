import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DynamicCommandsPlugin, interpolate, parseDefinition, runSandboxed,
  type DynamicCommandContext, type DynamicMessageData,
} from '../../src/plugins/dynamic-commands/index.js';

const message: DynamicMessageData = {
  sender: '5511999@s.whatsapp.net', pushName: 'Ana', groupId: '1203@g.us',
  text: 'um dois', args: ['um', 'dois'], prefix: '!', command: 'regras',
};

describe('dynamic-commands: validação', () => {
  it('aceita uma definição mínima e normaliza os nomes', () => {
    const { def, error } = parseDefinition({ command: 'Regras', aliases: ['Rules'], reply: 'oi' });
    assert.equal(error, undefined);
    assert.equal(def?.command, 'regras');
    assert.deepEqual(def?.aliases, ['rules']);
  });

  it('rejeita entradas inválidas com mensagem clara', () => {
    assert.match(parseDefinition({ command: 'com espaço', reply: 'x' }).error ?? '', /command/);
    assert.match(parseDefinition({ command: 'a', reply: 5 }).error ?? '', /reply/);
    assert.match(parseDefinition({ command: 'a', reply: 'x', mediaType: 'gif' }).error ?? '', /mediaType/);
    assert.match(parseDefinition({ command: 'a' }).error ?? '', /ao menos/);
    assert.match(parseDefinition([]).error ?? '', /objeto/);
  });
});

describe('dynamic-commands: variáveis', () => {
  it('substitui em uma única passada, sem reinterpretar o valor inserido', () => {
    const data = { ...message, pushName: '{{sender}}' };
    assert.equal(interpolate('Oi {{user}} / {{ args }} / {{group}}', data), 'Oi {{sender}} / um dois / 1203@g.us');
  });

  it('mantém variáveis desconhecidas como estão', () => {
    assert.equal(interpolate('{{nada}}', message), '{{nada}}');
  });
});

describe('dynamic-commands: sandbox do campo code', () => {
  it('devolve texto a partir de uma cópia dos dados', () => {
    assert.equal(runSandboxed("return ctx.args.length + ' palavras';", message), '2 palavras');
  });

  it('não dá acesso ao Node nem permite fugir pelo contexto', () => {
    assert.throws(() => runSandboxed("return process.version;", message));
    assert.throws(() => runSandboxed("return this.constructor.constructor('return process')().pid;", message));
    assert.throws(() => runSandboxed("return ctx.constructor.constructor('return process')().pid;", message));
  });

  it('interrompe laços infinitos', () => {
    assert.throws(() => runSandboxed('while (true) {}', message), /timed out/i);
  });
});

describe('dynamic-commands: plugin', () => {
  let dir: string;
  let plugin: DynamicCommandsPlugin;

  const logger = { debug() {}, info() {}, warn: (_k: string, _m?: unknown) => {}, error() {}, child() { return logger; } };
  const makeCtx = (builtins: string[] = []): never => ({
    rootPath: dir, logger, eventBus: {},
    rawConfig: { get: (key: string) => (key === 'dynamicCommands.path' ? join(dir, 'cmds.json') : undefined) },
    services: { register() {}, getOrNull: (id: string) => (id === 'iris/commands' ? { list: () => builtins } : null) },
  }) as never;

  const execCtx = (over: Partial<DynamicCommandContext> = {}): { ctx: DynamicCommandContext; replies: string[]; media: string[] } => {
    const replies: string[] = []; const media: string[] = [];
    const ctx: DynamicCommandContext = {
      message, isAdmin: false, isGroup: true,
      reply: async (t) => { replies.push(t); },
      sendMedia: async (_d, mime, o) => { media.push(`${mime}|${o.caption ?? ''}`); },
      logger: { info() {}, warn() {} },
      ...over,
    };
    return { ctx, replies, media };
  };

  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'iris-dyn-')); plugin = new DynamicCommandsPlugin(); });
  afterEach(async () => { await plugin.stop(makeCtx()); rmSync(dir, { recursive: true, force: true }); });

  const load = async (defs: unknown, builtins: string[] = []): Promise<void> => {
    writeFileSync(join(dir, 'cmds.json'), JSON.stringify(defs));
    await plugin.init(makeCtx(builtins));
    await plugin.start(makeCtx(builtins));
  };

  it('responde com variáveis, aliases e respeita enabled', async () => {
    await load([
      { command: 'regras', aliases: ['rules'], reply: 'Oi {{user}} em {{group}}' },
      { command: 'off', reply: 'x', enabled: false },
    ]);
    const { ctx, replies } = execCtx();
    assert.equal(await plugin.execute('RULES', ctx), 'executed');
    assert.deepEqual(replies, ['Oi Ana em 1203@g.us']);
    assert.equal(plugin.has('off'), false);
    assert.equal(await plugin.execute('off', ctx), 'not-found');
  });

  it('aplica groupOnly e adminOnly', async () => {
    await load([{ command: 'aviso', reply: 'ok', adminOnly: true, groupOnly: true }]);
    assert.equal(await plugin.execute('aviso', execCtx({ isGroup: false }).ctx), 'denied-group');
    assert.equal(await plugin.execute('aviso', execCtx({ isAdmin: false }).ctx), 'denied-admin');
    const admin = execCtx({ isAdmin: true });
    assert.equal(await plugin.execute('aviso', admin.ctx), 'executed');
    assert.deepEqual(admin.replies, ['ok']);
  });

  it('ignora nomes que já são comandos internos e entradas inválidas', async () => {
    await load([{ command: 'ping', reply: 'x' }, { command: 'ok', reply: 'y' }, { nada: true }], ['ping']);
    assert.equal(plugin.has('ping'), false);
    assert.equal(plugin.has('ok'), true);
  });

  it('só executa code quando allowCode está ligado', async () => {
    await load([{ command: 'c', reply: 'base', code: "return 'extra';" }]);
    const { ctx, replies } = execCtx();
    await plugin.execute('c', ctx);
    assert.deepEqual(replies, ['base']);
  });

  it('envia mídia de dentro do projeto e bloqueia caminhos fora dele', async () => {
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'a.png'), Buffer.from([1, 2, 3]));
    await load([
      { command: 'foto', reply: 'legenda', media: 'assets/a.png', mediaType: 'image' },
      { command: 'roubo', reply: 'texto', media: '../../etc/passwd' },
    ]);
    const ok = execCtx();
    await plugin.execute('foto', ok.ctx);
    assert.deepEqual(ok.media, ['image/png|legenda']);
    assert.deepEqual(ok.replies, []);

    const blocked = execCtx();
    await plugin.execute('roubo', blocked.ctx);
    assert.deepEqual(blocked.media, []);
    assert.deepEqual(blocked.replies, ['texto']);
  });

  it('recarrega quando o arquivo muda', async () => {
    await load([{ command: 'um', reply: '1' }]);
    assert.equal(plugin.has('dois'), false);
    writeFileSync(join(dir, 'cmds.json'), JSON.stringify([{ command: 'dois', reply: '2' }]));
    const future = new Date(Date.now() + 5_000);
    (await import('node:fs')).utimesSync(join(dir, 'cmds.json'), future, future);
    await plugin.reload();
    assert.equal(plugin.has('dois'), true);
    assert.equal(plugin.has('um'), false);
  });
});
