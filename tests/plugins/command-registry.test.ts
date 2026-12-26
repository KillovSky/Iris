import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { COMMAND_REGISTRY } from '../../src/modules/commands/registry.js';

const COMMANDS_DIR = resolve(import.meta.dirname, '..', '..', 'src', 'modules', 'commands');

/** `place` é relativo à pasta de comandos e aponta para o `.js` compilado. */
const sourceOf = (place: string): string => resolve(COMMANDS_DIR, place.replace(/\.js$/, '.ts'));
const entries = Object.entries(COMMAND_REGISTRY);

describe('registro de comandos', () => {
  it('não tem aliases reivindicados por mais de um comando', () => {
    const owners = new Map<string, Set<string>>();
    for (const [name, entry] of entries) {
      for (const alias of entry.alias) {
        const key = alias.toLowerCase();
        owners.set(key, (owners.get(key) ?? new Set<string>()).add(name));
      }
    }
    const conflicts = [...owners].filter(([, names]) => names.size > 1)
      .map(([alias, names]) => `${alias}: ${[...names].join(', ')}`);
    assert.deepEqual(conflicts, []);
  });

  it('aponta cada comando para um arquivo existente', () => {
    const missing = entries.filter(([, e]) => !existsSync(sourceOf(e.place))).map(([name]) => name);
    assert.deepEqual(missing, []);
  });

  it('exporta um handler em todos os módulos', async () => {
    const broken: string[] = [];
    for (const [name, entry] of entries) {
      try {
        const mod = await import(sourceOf(entry.place)) as { handler?: unknown; default?: { handler?: unknown } };
        const handler = mod.handler ?? mod.default?.handler;
        if (typeof handler !== 'function') broken.push(`${name}: sem handler`);
      } catch (err) {
        broken.push(`${name}: ${String(err).slice(0, 100)}`);
      }
    }
    assert.deepEqual(broken, []);
  });
});
