/** @file scripts/diagnostics/registry-doctor.ts Diagnóstico do registro de comandos. */
import { ModuleRegistry }  from '../../src/plugins/indexer/module-registry.js';
import { COMMAND_REGISTRY, countByCategory } from '../../src/modules/commands/registry.js';

const ROOT_DIR = new URL('../..', import.meta.url).pathname;

async function main(): Promise<void> {
  const reg = new ModuleRegistry({
    registryPath: `${ROOT_DIR}/databases/symlinks.json`,
    functionsDir: `${ROOT_DIR}/src/modules/commands`,
    rootDir:      ROOT_DIR,
  });

  await reg.load();
  await reg.seed(COMMAND_REGISTRY);
  await reg.seedFromDisk();

  const report = reg.integrityReport();

  console.log('── Diagnóstico do registro de comandos ─────────────────────');
  console.log(`Comandos canônicos (código): ${Object.keys(COMMAND_REGISTRY).length}`);
  console.log(`Comandos ativos (runtime):   ${report.totalCommands}`);
  console.log(`Aliases ativos (runtime):    ${report.totalAliases}`);
  console.log();
  console.log('Por categoria:');
  for (const [cat, count] of Object.entries(countByCategory())) {
    console.log(`  ${cat.padEnd(12)} ${count}`);
  }
  console.log();

  if (report.quarantined.length === 0) {
    console.log('✔ Nenhuma entrada em quarentena — registro saudável.');
  } else {
    console.log(`⚠ ${report.quarantined.length} entrada(s) em quarentena (arquivo não existe em disco):`);
    for (const q of report.quarantined) {
      console.log(`  - ${q.name} → ${q.place}`);
    }
    console.log();
    console.log('Isso normalmente significa que databases/symlinks.json tinha');
    console.log('entradas de comandos removidos/renomeados. Elas foram');
    console.log('automaticamente ignoradas e o arquivo já foi regenerado limpo.');
  }
  console.log('──────────────────────────────────────────────────────────');

  process.exitCode = report.quarantined.length === 0 ? 0 : 0; // informativo, nunca falha o build
}

main().catch((err: unknown) => {
  console.error('[ERR] Diagnóstico falhou:', err);
  process.exitCode = 1;
});
