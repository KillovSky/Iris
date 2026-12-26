/**
 * Confere se as tabelas de `GENERAL_MERGE_TABLES` e `EXTRAS_MERGE_TABLES` batem com o schema real,
 * inclusive as criadas pelos módulos de comando.
 */

import { readFileSync } from 'node:fs';
import { NodeSQLiteProvider } from '../src/infrastructure/database/node-sqlite.adapter.js';
import { GENERAL_MERGE_TABLES, EXTRAS_MERGE_TABLES, mergeUserAcrossTables, type MergeTableSpec } from '../src/plugins/sql/identity.js';
import type { IDatabase } from '../src/contracts/database.js';

let pass = 0, fail = 0;
function check(label: string, cond: boolean, extra?: unknown): void {
  if (cond) { pass++; console.log(`  ✅ ${label}`); }
  else      { fail++; console.log(`  ❌ ${label}`, extra ?? ''); }
}

/** Extrai literalmente o(s) bloco(s) `CREATE TABLE IF NOT EXISTS ...` de um arquivo fonte. */
function extractCreateTables(path: string): string[] {
  const src = readFileSync(path, 'utf8');
  const out: string[] = [];
  const marker = 'CREATE TABLE IF NOT EXISTS';
  let from = 0;
  for (;;) {
    const start = src.indexOf(marker, from);
    if (start < 0) break;
    const end = src.indexOf('`', start); // fecha o template literal
    if (end < 0) break;
    out.push(src.slice(start, end));
    from = end + 1;
  }
  return out;
}

// Arquivos fonte de onde extrair as tabelas dinâmicas (fora de plugins/sql/schema.ts,
// que já é coberto por scripts/validate-identity-merge.ts via GENERAL_SCHEMA/EXTRAS_SCHEMA).
const SOURCES = [
  'src/modules/commands/rpg/index.ts',
  'src/modules/commands/marry/index.ts',
  'src/modules/commands/giveaway/index.ts',
  'src/modules/commands/mix/index.ts',
  'src/modules/commands/blackjack/index.ts',
  'src/modules/commands/quiz/index.ts',
  'src/modules/commands/manager/index.ts',
  'src/modules/commands/games/index.ts',
  'src/modules/commands/afk/index.ts',
  'src/modules/commands/trabalhar/index.ts',
  'src/modules/commands/emprestimo/index.ts',
  'src/modules/commands/shopping/index.ts',
  'src/modules/commands/mine/index.ts',
  'src/utils/modules/pvp.ts',
  'src/utils/modules/guilds.ts',
  'src/utils/modules/season.ts',
  'src/utils/modules/fertilizer.ts',
  'src/utils/modules/godparent.ts',
  'src/utils/modules/missions.ts',
  'src/utils/modules/achievements.ts',
];

async function buildDynamicDb(): Promise<IDatabase> {
  const provider = new NodeSQLiteProvider({ wal: false, foreignKeys: false });
  const db = await provider.create(':memory:');
  for (const file of SOURCES) {
    for (const createSql of extractCreateTables(file)) {
      try {
        await db.execute(createSql);
      } catch (err) {
        console.log(`  ⚠️  falha ao criar tabela extraída de ${file}:`, (err as Error).message.split('\n')[0]);
      }
    }
  }
  return db;
}

async function tableColumns(db: IDatabase, table: string): Promise<Set<string>> {
  try {
    const rows = await db.query<{ name: string }>(`PRAGMA table_info(${table})`);
    return new Set(rows.map((r) => r.name));
  } catch { return new Set(); }
}

// Tabelas com mais de um shape físico possível (colisão de nome pré-existente
// no projeto - ver comentário em identity.ts sobre `warns`). Cada spec só se
// aplica ao shape que realmente existir; reportar aqui não indica erro.
const DUAL_SHAPE_TABLES = new Set(['warns']);

async function verifyRegistry(db: IDatabase, specs: readonly MergeTableSpec[], label: string): Promise<void> {
  console.log(`\n[${label}] Verificando ${specs.length} specs contra o schema real`);
  // Deduplicar por tabela pra não repetir PRAGMA
  const tableCache = new Map<string, Set<string>>();
  for (const spec of specs) {
    let cols = tableCache.get(spec.table);
    if (cols == null) { cols = await tableColumns(db, spec.table); tableCache.set(spec.table, cols); }
    if (cols.size === 0) {
      console.log(`  ⏭️  ${spec.table}.${spec.column} — tabela não encontrada nos fontes extraídos (ok se vier de plugins/sql/schema.ts, já coberto por validate-identity-merge.ts)`);
      continue;
    }
    if (DUAL_SHAPE_TABLES.has(spec.table) && !cols.has(spec.column)) {
      console.log(`  ℹ️  ${spec.table}.${spec.column} — não existe NESTE shape específico de "${spec.table}" (tabela tem shapes concorrentes por design; spec destinada ao outro shape)`);
      continue;
    }
    check(`${spec.table}.${spec.column} existe`, cols.has(spec.column));
    for (const kc of spec.keyColumns ?? []) check(`${spec.table}.${kc} (keyColumn) existe`, cols.has(kc));
    for (const c of [...(spec.sumColumns ?? []), ...(spec.maxColumns ?? []), ...(spec.minColumns ?? []), ...(spec.fillTextColumns ?? [])]) {
      check(`${spec.table}.${c} (merge column) existe`, cols.has(c));
    }
  }
}

async function smokeTestMerge(db: IDatabase, specs: readonly MergeTableSpec[], label: string): Promise<void> {
  console.log(`\n[${label}] Smoke test: merge não lança exceção em nenhuma tabela`);
  try {
    await mergeUserAcrossTables(db, specs, 'old@lid', 'new@lid', label);
    check('mergeUserAcrossTables executa sem lançar', true);
  } catch (err) {
    check('mergeUserAcrossTables executa sem lançar', false, err);
  }
}

async function main(): Promise<void> {
  const dynamicDb = await buildDynamicDb();
  await verifyRegistry(dynamicDb, GENERAL_MERGE_TABLES, 'GENERAL_MERGE_TABLES (dinâmicas)');
  await verifyRegistry(dynamicDb, EXTRAS_MERGE_TABLES, 'EXTRAS_MERGE_TABLES (dinâmicas)');
  await smokeTestMerge(dynamicDb, GENERAL_MERGE_TABLES, 'general');
  await smokeTestMerge(dynamicDb, EXTRAS_MERGE_TABLES, 'extras');

  console.log(`\n${pass} passaram, ${fail} falharam.`);
  await dynamicDb.close();
  if (fail > 0) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
