/** Verificação manual, ponta a ponta, da unificação de identidades LID/PN. */

import { NodeSQLiteProvider } from '../src/infrastructure/database/node-sqlite.adapter.js';
import { GENERAL_SCHEMA, GENERAL_MIGRATIONS, EXTRAS_SCHEMA } from '../src/plugins/sql/schema.js';
import { UserRepository, LevelingRepository } from '../src/plugins/sql/repositories.js';

let pass = 0, fail = 0;
function check(label: string, cond: boolean, extra?: unknown): void {
  if (cond) { pass++; console.log(`  ✅ ${label}`); }
  else      { fail++; console.log(`  ❌ ${label}`, extra ?? ''); }
}

async function main(): Promise<void> {
  const provider = new NodeSQLiteProvider({ wal: false, foreignKeys: false });
  const general = await provider.create(':memory:');
  const extras  = await provider.create(':memory:');

  for (const sql of Object.values(GENERAL_SCHEMA)) await general.execute(sql);
  for (const sql of GENERAL_MIGRATIONS) { try { await general.execute(sql); } catch { /* ignore */ } }
  for (const sql of Object.values(EXTRAS_SCHEMA))  await extras.execute(sql);

  const users    = new UserRepository(general, extras);
  const leveling = new LevelingRepository(general);

  const PN  = '551199990000@s.whatsapp.net';
  const LID = '281476500000000@lid';
  const SERVER = 'default';

  // Só existe a linha por PN: o upsert deve renomeá-la para o LID sem perder dados.
  console.log('\n[Cenário A] Linha órfã por PN → renomeação para LID');
  await users.upsert(PN, SERVER);
  await users.addCoins(PN, SERVER, 500);
  await leveling.upsert(PN, 'grp1', SERVER);
  await leveling.addXp(PN, 'grp1', SERVER, 1000);

  const beforeA = await users.findById(PN, SERVER);
  check('linha órfã por PN existe antes do merge', beforeA?.coins === 500, beforeA);

  const merged = await users.upsert(LID, SERVER, PN);
  const orphanGone = await users.findById(PN, SERVER);
  const lvlRow = await leveling.findByUserAndGroup(LID, 'grp1', SERVER);
  const lvlRowOld = await leveling.findByUserAndGroup(PN, 'grp1', SERVER);

  check('linha final tem id = LID', merged.id === LID, merged);
  check('coins preservados na renomeação (500)', merged.coins === 500, merged.coins);
  check('pn gravado na linha final', merged.pn === PN, merged.pn);
  check('linha órfã por PN não existe mais em users', orphanGone === undefined, orphanGone);
  check('leveling também migrou pra LID (xp=1000)', lvlRow?.xp === 1000, lvlRow);
  check('leveling não deixou linha órfã por PN', lvlRowOld === undefined, lvlRowOld);

  // Cenário B - a mesma pessoa já tinha DUAS linhas divergentes (uma por
  // PN, outra por LID, cada uma com dados próprios) quando o merge roda.
  // Devem ser somadas/mescladas em uma linha só.
  console.log('\n[Cenário B] Linhas já divergiram → mescla com soma/max');
  const PN2  = '551188880000@s.whatsapp.net';
  const LID2 = '281476500000001@lid';

  await users.upsert(PN2, SERVER);   // linha antiga, criada só por PN
  await users.addCoins(PN2, SERVER, 300);
  await users.update(PN2, SERVER, { level: 5 });

  await users.upsert(LID2, SERVER);  // linha nova, já criada por LID (cache quente desde o início)
  await users.addCoins(LID2, SERVER, 700);
  await users.update(LID2, SERVER, { level: 3 });

  await leveling.upsert(PN2, 'grp1', SERVER);
  await leveling.addXp(PN2, 'grp1', SERVER, 200);
  await leveling.upsert(LID2, 'grp1', SERVER);
  await leveling.addXp(LID2, 'grp1', SERVER, 150);

  const mergedB = await users.upsert(LID2, SERVER, PN2);
  const orphanGoneB = await users.findById(PN2, SERVER);
  const lvlRowB = await leveling.findByUserAndGroup(LID2, 'grp1', SERVER);

  check('coins somados (300+700=1000)', mergedB.coins === 1000, mergedB.coins);
  check('level = MAX(5,3) = 5 (não regride)', mergedB.level === 5, mergedB.level);
  check('pn gravado na linha final', mergedB.pn === PN2, mergedB.pn);
  check('linha órfã por PN removida', orphanGoneB === undefined, orphanGoneB);
  check('leveling xp somado (200+150=350)', lvlRowB?.xp === 350, lvlRowB);

  // Cenário C - mensagens subsequentes da MESMA pessoa (já com LID
  // conhecido) não devem duplicar nem re-disparar merge desnecessário.
  console.log('\n[Cenário C] Idempotência — upserts repetidos não duplicam');
  await users.upsert(LID, SERVER, PN);
  await users.upsert(LID, SERVER, PN);
  const allRows = await general.query<{ id: string }>('SELECT id FROM users WHERE server = ?', [SERVER]);
  const idsForThisPerson = allRows.filter((r) => r.id === LID || r.id === PN);
  check('só existe UMA linha pra essa pessoa após upserts repetidos', idsForThisPerson.length === 1, idsForThisPerson);

  console.log(`\n${pass} passaram, ${fail} falharam.`);
  await general.close();
  await extras.close();
  if (fail > 0) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
