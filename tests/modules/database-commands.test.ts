// Comandos que gravam no SQLite, executados contra bancos criados do zero.

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SqlPlugin }                    from '../../src/plugins/sql/index.js';
import type { PluginContext }           from '../../src/contracts/plugin.js';
import type { CommandContext }          from '../../src/modules/commands/contracts.js';
import mineModule from '../../src/modules/commands/mine/index.js';
import managerModule from '../../src/modules/commands/manager/index.js';
import cheatsModule from '../../src/modules/commands/cheats/index.js';
import everyoneModule from '../../src/modules/commands/everyone/index.js';

const ADMIN  = '5511000@s.whatsapp.net';
const MEMBER = '5511888@s.whatsapp.net';
const BOT    = '5511777@s.whatsapp.net';

const dir    = mkdtempSync(join(tmpdir(), 'iris-db-'));
const sql    = new SqlPlugin();
const logger = { info() {}, debug() {}, warn() {}, error() {} };

before(async () => {
  await (sql as unknown as { onInit(ctx: PluginContext): Promise<void> })
    .onInit({ config: { databaseDir: dir }, logger } as unknown as PluginContext);
});

after(async () => {
  await (sql as unknown as { onDispose(): Promise<void> }).onDispose();
  rmSync(dir, { recursive: true, force: true });
});

function context(command: string, args: string[], chatId: string) {
  const sent: string[] = [];
  const participants = [{ id: ADMIN, admin: 'admin' }, { id: MEMBER }, { id: BOT, admin: 'admin' }];
  const record = async (_to: unknown, text: string) => { sent.push(text); return 'id'; };
  const ctx = {
    args, argl: args.map((a) => a.toLowerCase()), sql, logger,
    message: {
      command, args, body: args.join(' '), mentions: [MEMBER],
      chat: { id: chatId, isGroup: true }, sender: { id: ADMIN, displayName: 'Ana' },
    },
    session: { botId: BOT, reply: record, sendText: record },
    groups:  { getGroupMetadata: async () => ({ participants }), updateParticipants: async () => undefined },
    perms:   { isOwner: (id: string) => id === ADMIN, hasLevel: async () => true },
    chat:    { isAdmin: true, admins: [ADMIN, BOT] },
    i18n:    { t: (key: string, vars: Record<string, unknown> = {}) => `${key} ${JSON.stringify(vars)}` },
  } as unknown as CommandContext;
  return { ctx, sent };
}

describe('comandos com banco de dados', () => {
  it('um banco extras existente ganha a coluna gain_wood na inicialização', async () => {
    const old = mkdtempSync(join(tmpdir(), 'iris-old-'));
    const first = new SqlPlugin();
    const start = (p: SqlPlugin) => (p as unknown as { onInit(ctx: PluginContext): Promise<void> })
      .onInit({ config: { databaseDir: old }, logger } as unknown as PluginContext);
    const stop = (p: SqlPlugin) => (p as unknown as { onDispose(): Promise<void> }).onDispose();
    await start(first);
    await first.extras.execute('ALTER TABLE mining_sessions DROP COLUMN gain_wood');
    await stop(first);

    const second = new SqlPlugin();
    await start(second);
    await second.extras.query('SELECT gain_wood FROM mining_sessions');
    await stop(second);
    rmSync(old, { recursive: true, force: true });
  });

  it('!mine start grava a sessão, incluindo a madeira', async () => {
    await sql.extras.execute(`INSERT INTO inventories (user_id, item_id, quantity) VALUES (?, 'mining_area', 1)`, [ADMIN]);
    await sql.extras.execute(`INSERT INTO pickaxe_inventory (user_id, server, pickaxe, durability) VALUES (?, 'default', 'wood', 5)`, [ADMIN]);
    await mineModule.handler(context('mine', ['start', 'wood'], 'mine@g.us').ctx);
    const row = await sql.extras.queryOne<{ active: number }>('SELECT active, gain_wood FROM mining_sessions WHERE user_id = ?', [ADMIN]);
    assert.equal(row?.active, 1);
  });

  it('!warn, !warns, !unwarn e !cheat resetwarn mantêm a contagem real', async () => {
    const chat = 'warn@g.us';
    const count = async () => (await sql.general.queryOne<{ n: number }>(
      'SELECT COUNT(*) AS n FROM warn_history WHERE uid=? AND group_id=?', [MEMBER, chat]))?.n;

    await managerModule.handler(context('warn', [], chat).ctx);
    const second = context('warn', [], chat);
    await managerModule.handler(second.ctx);
    assert.match(second.sent.join(), /"count":"2"/);
    assert.equal((await sql.warns.find(MEMBER, chat))?.amount, 2);

    const list = context('warns', [], chat);
    await managerModule.handler(list.ctx);
    assert.match(list.sent.join(), /command\.manager\.warns_list/);

    await managerModule.handler(context('unwarn', [], chat).ctx);
    assert.equal(await count(), 1);
    assert.equal((await sql.warns.find(MEMBER, chat))?.amount, 1);

    await cheatsModule.handler(context('cheat', ['resetwarn'], chat).ctx);
    assert.equal(await count(), 0);
    assert.equal(await sql.warns.find(MEMBER, chat), undefined);
  });

  it('!everyone menciona um grupo registrado que não está silenciado', async () => {
    await sql.groups.upsert('all@g.us');
    const { ctx, sent } = context('everyone', [], 'all@g.us');
    await everyoneModule.handler(ctx);
    assert.match(sent.join(), /@5511888/);
  });

  it('!everyone continua respeitando o muteall', async () => {
    await sql.groups.upsert('mute@g.us');
    await sql.groups.update('mute@g.us', 'default', { muteall: 1 });
    const { ctx, sent } = context('everyone', [], 'mute@g.us');
    await everyoneModule.handler(ctx);
    assert.match(sent.join(), /command\.everyone\.muted/);
  });

  it('!everyone -online usa a atividade registrada pelo dispatcher', async () => {
    await sql.general.execute(`CREATE TABLE IF NOT EXISTS user_message_stats (
      uid TEXT NOT NULL, chat_id TEXT NOT NULL, msg_count INTEGER NOT NULL DEFAULT 0,
      last_seen INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (uid, chat_id))`);
    await sql.general.execute('INSERT INTO user_message_stats VALUES (?, ?, 1, ?)', [MEMBER, 'on@g.us', Date.now()]);
    const { ctx, sent } = context('everyone', ['-online'], 'on@g.us');
    await everyoneModule.handler(ctx);
    assert.match(sent.join(), /@5511888/);
    assert.doesNotMatch(sent.join(), /@5511000/);
  });
});
