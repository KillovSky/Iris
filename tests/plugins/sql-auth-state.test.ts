import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createNodeSqliteAuthState,
  type BaileysAuthResult,
} from '../../src/plugins/session/adapters/sql-auth-state.adapter.js';

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

describe('auth state SQLite (node:sqlite)', () => {
  let dir: string;
  let dbPath: string;
  let auth: BaileysAuthResult;

  beforeEach(async () => {
    dir    = mkdtempSync(join(tmpdir(), 'iris-auth-'));
    dbPath = join(dir, 'auth.db');
    auth   = await createNodeSqliteAuthState(dbPath, 'main');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('enumera ids e valores de um tipo, em mais de uma página', async () => {
    const keys    = auth.state.keys;
    const entries: Record<string, Record<string, unknown>> = {};
    for (let i = 0; i < 1_203; i++) entries[`k${i}`] = { n: i, raw: Buffer.from([i % 255]) };
    await keys.set({ 'pre-key': entries as never });

    const ids    = await collect(keys.listIds!('pre-key'));
    const values = await collect(keys.list!('pre-key'));

    assert.equal(ids.length, 1_203);
    assert.equal(values.length, 1_203);
    assert.ok(Buffer.isBuffer((values[0]![1] as { raw: unknown }).raw));
  });

  it('não mistura `sender-key` com `sender-key-memory`', async () => {
    const keys = auth.state.keys;
    await keys.set({
      'sender-key':        { 'grupo::autor::0': { v: 1 } },
      'sender-key-memory': { grupo: { autor: true } },
    } as never);

    assert.deepEqual(await collect(keys.listIds!('sender-key')), ['grupo::autor::0']);
    assert.deepEqual(await collect(keys.listIds!('sender-key-memory')), ['grupo']);
  });

  it('clear() remove as chaves da sessão e preserva credenciais e outras sessões', async () => {
    const other = await createNodeSqliteAuthState(dbPath, 'outra');
    await auth.state.keys.set({ session: { a: { v: 1 } } } as never);
    await other.state.keys.set({ session: { b: { v: 2 } } } as never);
    await auth.saveCreds();

    await auth.state.keys.clear!();

    assert.deepEqual(await collect(auth.state.keys.listIds!('session')), []);
    assert.deepEqual(await collect(other.state.keys.listIds!('session')), ['b']);

    const reopened = await createNodeSqliteAuthState(dbPath, 'main');
    const before   = auth.state.creds as { advSecretKey: string; noiseKey: { private: Buffer } };
    const after    = reopened.state.creds as typeof before;
    assert.equal(after.advSecretKey, before.advSecretKey);
    assert.ok(Buffer.from(after.noiseKey.private).equals(Buffer.from(before.noiseKey.private)));
  });
});
