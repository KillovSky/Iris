// Corrige, em bancos JÁ EXISTENTES, usuários duplicados por conta da confusão histórica entre PN
// (`@s.whatsapp.net`) e LID (`@lid`) - o mesmo problema que `plugins/sql/identity.ts` previne dali
// pra frente em cada mensagem nova.

import { resolve as pathResolve } from 'node:path';
import { NodeSQLiteProvider } from '../src/infrastructure/database/node-sqlite.adapter.js';
import { GENERAL_SCHEMA, GENERAL_MIGRATIONS, EXTRAS_SCHEMA } from '../src/plugins/sql/schema.js';
import { UserRepository } from '../src/plugins/sql/repositories.js';
import type { IDatabase } from '../src/contracts/database.js';

interface Args { dir: string; session: string; dryRun: boolean; }

function parseArgs(argv: string[]): Args {
  let dir = './databases';
  let session = 'default';
  let dryRun = false;
  for (const arg of argv) {
    if (arg === '--dry-run') dryRun = true;
    else if (arg.startsWith('--dir=')) dir = arg.slice('--dir='.length);
    else if (arg.startsWith('--session=')) session = arg.slice('--session='.length);
  }
  return { dir, session, dryRun };
}

/** Um par LID↔PN descoberto no mapeamento oficial do Baileys. */
interface LidPnPair { lid: string; pn: string; }

/**
 * Lê todos os pares LID↔PN conhecidos pelo Baileys, a partir das entradas
 * `lid-mapping-<lidUser>_reverse` (a direção reversa já contém o par completo - lidUser vem da própria
 * chave, pnUser é o valor armazenado).
 */
async function readLidPnPairs(authDb: IDatabase, sessionId: string): Promise<LidPnPair[]> {
  const rows = await authDb.query<{ key: string; value: string }>(
    `SELECT key, value FROM baileys_auth WHERE session_id = ? AND key LIKE 'lid-mapping-%\\_reverse' ESCAPE '\\'`,
    [sessionId],
  );
  const pairs: LidPnPair[] = [];
  for (const row of rows) {
    const lidUser = row.key.slice('lid-mapping-'.length, -'_reverse'.length);
    if (lidUser === '') continue;
    let pnUser: unknown;
    try { pnUser = JSON.parse(row.value); } catch { continue; }
    if (typeof pnUser !== 'string' || pnUser === '') continue;
    pairs.push({ lid: `${lidUser}@lid`, pn: `${pnUser}@s.whatsapp.net` });
  }
  return pairs;
}

async function main(): Promise<void> {
  const { dir, session, dryRun } = parseArgs(process.argv.slice(2));
  console.log(`\n🔧 Reconciliação de identidade LID/PN — Íris`);
  console.log(`   Diretório de bancos: ${pathResolve(dir)}`);
  console.log(`   Sessão: ${session}`);
  console.log(`   Modo: ${dryRun ? 'DRY-RUN (nada será escrito)' : 'EXECUÇÃO REAL'}\n`);

  const provider = new NodeSQLiteProvider({ wal: true, foreignKeys: false });
  const authDb    = await provider.create(pathResolve(dir, 'baileys_auth.db'));
  const generalDb = await provider.create(pathResolve(dir, 'general.db'));
  const extrasDb  = await provider.create(pathResolve(dir, 'extras.db'));

  // Garante o schema atual (coluna `pn`). Em --dry-run nada é escrito.
  if (!dryRun) {
    for (const sql of Object.values(GENERAL_SCHEMA)) await generalDb.execute(sql);
    for (const sql of GENERAL_MIGRATIONS) { try { await generalDb.execute(sql); } catch { /* coluna já existe */ } }
    for (const sql of Object.values(EXTRAS_SCHEMA)) await extrasDb.execute(sql);
  }

  const pairs = await readLidPnPairs(authDb, session);
  console.log(`📇 ${pairs.length} par(es) LID↔PN conhecidos pelo Baileys.\n`);

  if (pairs.length === 0) {
    console.log('Nada a fazer — ou o Baileys ainda não sincronizou nenhum mapeamento, ou a sessão informada está errada.');
    console.log('Dica: rode o bot normalmente por um tempo (ele aprende os mapeamentos ao conversar/receber grupos) e rode este script de novo.');
    await Promise.all([authDb.close(), generalDb.close(), extrasDb.close()]);
    return;
  }

  const servers = (await generalDb.query<{ server: string }>('SELECT DISTINCT server FROM users')).map((r) => r.server);
  if (servers.length === 0) servers.push('default');
  console.log(`🌐 Servidores encontrados em \`users\`: ${servers.join(', ')}\n`);

  const users = new UserRepository(generalDb, extrasDb);

  let mergedCount = 0;
  let skippedCount = 0;

  for (const server of servers) {
    for (const { lid, pn } of pairs) {
      const legacyRow = await generalDb.queryOne<{ id: string }>('SELECT id FROM users WHERE id = ? AND server = ?', [pn, server]);
      if (legacyRow == null) { skippedCount++; continue; } // nenhuma linha órfã por PN nesse servidor — nada a fazer

      if (dryRun) {
        const canonicalExists = await generalDb.queryOne<{ id: string }>('SELECT id FROM users WHERE id = ? AND server = ?', [lid, server]);
        console.log(
          canonicalExists == null
            ? `  [dry-run] renomearia users.id=${pn} → ${lid} (server=${server})`
            : `  [dry-run] mesclaria users.id=${pn} + ${lid} (server=${server}) numa linha só`,
        );
        mergedCount++;
        continue; // dry-run NUNCA chama users.upsert() — só leitura, zero escrita.
      }

      await users.upsert(lid, server, pn);
      mergedCount++;
      console.log(`  ✅ reconciliado: ${pn} → ${lid} (server=${server})`);
    }
  }

  console.log(`\n${mergedCount} usuário(s) reconciliado(s)${dryRun ? ' (simulado)' : ''}, ${skippedCount} par(es) sem linha órfã (nada a fazer).`);
  if (dryRun) console.log('Rode sem --dry-run pra aplicar de verdade.');

  await Promise.all([authDb.close(), generalDb.close(), extrasDb.close()]);
}

main().catch((err) => { console.error('❌ Falha na reconciliação:', err); process.exit(1); });
