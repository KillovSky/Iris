import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TtlCache } from '../../src/plugins/session/adapters/ttl-cache.js';

describe('TtlCache', () => {
  it('retorna o valor guardado e undefined para chave inexistente', () => {
    const cache = new TtlCache<number>({ ttlMs: 1_000, maxEntries: 10 });
    cache.set('a', 1);
    assert.equal(cache.get('a'), 1);
    assert.equal(cache.get('b'), undefined);
  });

  it('expira entradas depois do TTL', async () => {
    const cache = new TtlCache<number>({ ttlMs: 10, maxEntries: 10 });
    cache.set('a', 1);
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(cache.get('a'), undefined);
    assert.equal(cache.size, 0);
  });

  it('remove as entradas mais antigas ao passar do limite', () => {
    const cache = new TtlCache<number>({ ttlMs: 1_000, maxEntries: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    assert.equal(cache.get('a'), undefined);
    assert.equal(cache.get('b'), 2);
    assert.equal(cache.get('c'), 3);
  });

  it('del e flushAll limpam as entradas', () => {
    const cache = new TtlCache<number>({ ttlMs: 1_000, maxEntries: 10 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.del('a');
    assert.equal(cache.get('a'), undefined);
    cache.flushAll();
    assert.equal(cache.size, 0);
  });
});
