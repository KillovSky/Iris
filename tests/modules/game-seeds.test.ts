// Conteúdo inicial dos jogos.

import { it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SqlPlugin }          from '../../src/plugins/sql/index.js';
import { DialoguePlugin }     from '../../src/plugins/dialogue/index.js';
import type { PluginContext } from '../../src/contracts/plugin.js';

type Init = { onInit(ctx: PluginContext): Promise<void> };

it('um banco novo recebe conteúdo dos jogos em pt-BR e en-US', async () => {
  const dir    = mkdtempSync(join(tmpdir(), 'iris-seed-'));
  const logger = { info() {}, debug() {}, warn() {}, error() {} };
  const sql    = new SqlPlugin();
  await (sql as unknown as Init).onInit({ config: { databaseDir: dir }, logger } as unknown as PluginContext);
  await (new DialoguePlugin() as unknown as Init).onInit({
    config: {}, logger,
    services: { get: () => sql, tryGet: () => sql, has: () => true, register() {} },
    eventBus: { on: () => () => undefined, subscribe: () => () => undefined, emit: async () => undefined },
  } as unknown as PluginContext);

  for (const lang of ['pt-BR', 'en-US']) {
    for (const category of ['curiosidade', 'forca', 'quiz', 'piadas', 'verdadeoudesia', 'jokenpo']) {
      const rows = await sql.dialogues.getAllPluginDialogues(category, null, lang);
      assert.ok(rows.length > 0, `${category} vazio em ${lang}`);
    }
  }
  rmSync(dir, { recursive: true, force: true });
});
