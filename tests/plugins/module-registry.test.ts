import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
/** Resolução de alias no ModuleRegistry. */
import { describe, it, before } from 'node:test';
import assert                   from 'node:assert/strict';
import { join }                 from 'node:path';
import { writeFile, rm, mkdir } from 'node:fs/promises';
import { ModuleRegistry }       from '../../src/plugins/indexer/module-registry.js';

const TMP = mkdtempSync(join(tmpdir(), 'iris-registry-test-'));
const REG = join(TMP, 'symlinks.json');

const SAMPLE_JSON = {
  ping: {
    place: 'src/modules/commands/ping/index.ts',
    alias: ['ping', 'latency', 'pong'],
  },
  perfil: {
    place: 'src/modules/commands/perfil/index.ts',
    alias: ['perfil', 'profile', 'card'],
  },
};

describe('ModuleRegistry', () => {
  let reg: ModuleRegistry;

  before(async () => {
    await mkdir(TMP, { recursive: true });
    await writeFile(REG, JSON.stringify(SAMPLE_JSON, null, 2));

    // seed() só registra arquivos que existem em disco.
    for (const cmd of ['ping', 'perfil']) {
      await mkdir(join(TMP, cmd), { recursive: true });
      await writeFile(join(TMP, cmd, 'index.ts'), '// stub de teste\n');
    }

    reg = new ModuleRegistry({ registryPath: REG, functionsDir: TMP, rootDir: TMP });
    await reg.load();
  });

  it('resolve alias primário', async () => {
    const entry = await reg.resolve('ping');
    assert.ok(entry, 'ping não resolvido');
    assert.ok(entry.alias.includes('ping'), 'alias não contém ping');
  });

  it('resolve alias secundário (latency → ping)', async () => {
    const entry = await reg.resolve('latency');
    assert.ok(entry, 'latency não resolvido via alias');
    assert.ok(entry.alias.includes('ping'), 'entry não é do ping');
  });

  it('resolve alias em uppercase (case-insensitive)', async () => {
    const entry = await reg.resolve('PING');
    assert.ok(entry, 'PING em uppercase não resolvido');
  });

  it('resolve perfil e todos seus aliases', async () => {
    for (const alias of ['perfil', 'profile', 'card']) {
      const entry = await reg.resolve(alias);
      assert.ok(entry, `alias '${alias}' não resolvido para perfil`);
    }
  });

  it('retorna null para alias desconhecido', async () => {
    const entry = await reg.resolve('comando_que_nao_existe_xyz');
    assert.equal(entry, null, 'deveria retornar null para alias desconhecido');
  });

  it('resolveSync funciona sem I/O', () => {
    const entry = reg.resolveSync('pong');
    assert.ok(entry, 'resolveSync não encontrou pong');
  });

  it('entries() retorna cópia imutável', () => {
    const entries = reg.entries();
    assert.ok('ping' in entries, 'ping não está em entries');
    assert.ok('perfil' in entries, 'perfil não está em entries');
  });

  it('seed() registra novos aliases corretamente', async () => {
    // Cria o arquivo real exigido por seed().
    await mkdir(join(TMP, 'test'), { recursive: true });
    await writeFile(join(TMP, 'test', 'index.ts'), '// stub de teste\n');

    await reg.seed({
      test: { place: './test/index.js', alias: ['test', 'teste', 't'] },
    });
    const entry = await reg.resolve('teste');
    assert.ok(entry, 'alias teste não foi registrado após seed()');
    assert.ok(entry.alias.includes('test'), 'entry.alias não contém test');
  });

  it('seed() nunca registra comando cujo arquivo não existe em disco', async () => {
    // Passa o conjunto canônico completo, como no uso real de seed().
    await reg.seed({
      ping:     { place: './ping/index.js',     alias: ['ping', 'latency', 'pong'] },
      perfil:   { place: './perfil/index.js',   alias: ['perfil', 'profile', 'card'] },
      test:     { place: './test/index.js',     alias: ['test', 'teste', 't'] },
      fantasma: { place: './fantasma/index.js', alias: ['fantasma', 'ghost'] },
    });
    const entry = await reg.resolve('fantasma');
    assert.equal(entry, null, 'comando fantasma não deveria resolver — arquivo não existe em disco');
    const report = reg.integrityReport();
    assert.ok(
      report.quarantined.some((q) => q.name === 'fantasma'),
      'entrada fantasma deveria aparecer em integrityReport().quarantined',
    );
    // Garante que comandos reais não foram afetados pela entrada fantasma
    assert.ok(await reg.resolve('ping'), 'ping não deveria ser afetado pela entrada fantasma');
  });

  it('seed() corrige place do ambiente errado (dist → src)', async () => {
    // Cria entrada com place apontando para dist/ (modo compilado)
    const distReg = new ModuleRegistry({
      registryPath: join(TMP, 'dist_symlinks.json'),
      functionsDir: TMP,
      rootDir: TMP,
    });
    await mkdir(join(TMP, 'ping2'), { recursive: true });
    await writeFile(join(TMP, 'ping2', 'index.ts'), '// stub de teste\n');
    await writeFile(join(TMP, 'dist_symlinks.json'), JSON.stringify({
      ping2: { place: 'dist/modules/commands/ping2/index.js', alias: ['ping2'] },
    }));
    await distReg.load();
    await distReg.seed({
      ping2: { place: './ping2/index.js', alias: ['ping2', 'p2'] },
    });
    const entry = distReg.resolveSync('ping2');
    assert.ok(entry, 'ping2 não resolvido após seed()');
    // O place deve estar corrigido para o ambiente atual (tsx neste processo)
    const mode = process.argv[1]?.endsWith('.ts') ? 'tsx' : 'compiled';
    if (mode === 'tsx') {
      assert.ok(!entry.place.startsWith('dist/'), `place ainda aponta para dist/: ${entry.place}`);
    }
  });
});

// Cleanup
process.on('exit', () => { rm(TMP, { recursive: true, force: true }).catch(() => {}); });
