// Auditoria de consistência: declarações que apontam para algo que não existe, e o contrário.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();

function walk(dir: string, filter: (path: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'dist') continue;
    if (statSync(path).isDirectory()) walk(path, filter, out);
    else if (filter(path)) out.push(path);
  }
  return out;
}

const read = (path: string): string => readFileSync(path, 'utf-8');
const SRC = walk(join(ROOT, 'src'), (p) => p.endsWith('.ts'));
const rel = (path: string): string => relative(ROOT, path);

function flatten(object: unknown, prefix = '', out: Record<string, unknown> = {}): Record<string, unknown> {
  for (const [key, value] of Object.entries(object as Record<string, unknown>)) {
    const full = prefix === '' ? key : `${prefix}.${key}`;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) flatten(value, full, out);
    else out[full] = value;
  }
  return out;
}

const catalogs = {
  'pt-BR': flatten(JSON.parse(read(join(ROOT, 'locales/pt-BR.json')))),
  'en-US': flatten(JSON.parse(read(join(ROOT, 'locales/en-US.json')))),
};

/** Plugins declarados (`meta.id`) e as classes que os implementam. */
const pluginIds = new Map<string, string>();
/**
 * Serviços que não são plugins: `kernel.provideService(...)` no bootstrap e
 * `ctx.services.register(...)` nos plugins.
 */
const extraServiceIds = new Set<string>();
const pluginClasses = new Map<string, string>();
for (const file of SRC) {
  const text = read(file);
  for (const m of text.matchAll(/export class (\w+) extends BasePlugin/g)) pluginClasses.set(m[1] ?? '', rel(file));
  for (const m of text.matchAll(/(?:provideService|services\.register)(?:<[^>]*>)?\(\s*'([^']+)'/g)) extraServiceIds.add(m[1] ?? '');
  for (const m of text.matchAll(/readonly meta\s*=\s*\{[^}]*?id:\s*'([^']+)'/gs)) pluginIds.set(m[1] ?? '', rel(file));
}

/** Entradas do registro de comandos (aceita o formato em várias linhas). */
interface Entry { name: string; place: string; alias: string[] }
const registry: Entry[] = [];
for (const file of walk(join(ROOT, 'src/modules/commands/registry'), (p) => p.endsWith('.ts'))) {
  for (const m of read(file).matchAll(/\n\s*(\w+):\s*\{\s*place:\s*'([^']+)',(?:\s*\/\/[^\n]*\n)*\s*alias:\s*\[([^\]]*)\]/gs)) {
    registry.push({ name: m[1] ?? '', place: m[2] ?? '', alias: [...(m[3] ?? '').matchAll(/'([^']+)'/g)].map((a) => (a[1] ?? '').toLowerCase()) });
  }
}

describe('auditoria: textos (i18n)', () => {
  // Exemplos em comentários de contrato, não são chaves reais.
  const DOC_EXAMPLES = new Set(['chave.hierarquica']);

  it('toda chave de tradução usada no código existe nos dois idiomas', () => {
    const missing: string[] = [];
    for (const file of SRC) {
      const text = read(file);
      const keys = new Set<string>();
      for (const m of text.matchAll(/\b(?:i18n|t)\.t\(\s*(['"`])([^'"`$]+?)\1/g)) keys.add(m[2] ?? '');
      for (const m of text.matchAll(/getDialogue\([^,]+,\s*[^,]+,\s*'[^']+',\s*'[^']+',\s*'([^']+)'/g)) keys.add(m[1] ?? '');
      for (const key of keys) {
        if (DOC_EXAMPLES.has(key)) continue;
        for (const [lang, catalog] of Object.entries(catalogs)) {
          if (!(key in catalog)) missing.push(`${lang}: ${key} (${rel(file)})`);
        }
      }
    }
    assert.deepEqual(missing, []);
  });

  it('os comandos citados nos textos (!comando) existem no registro', () => {
    const known = new Set(registry.flatMap((e) => e.alias));
    for (const m of read(join(ROOT, 'src/modules/commands/registry/media.ts')).matchAll(/'([a-z0-9\-]+)'/g)) known.add(m[1] ?? '');
    const unknown: string[] = [];
    for (const [key, value] of Object.entries(catalogs['pt-BR'])) {
      if (typeof value !== 'string') continue;
      for (const m of value.matchAll(/(?<![\w/`])[*_`]?!([a-zA-ZÀ-ÿ][a-zA-Z0-9À-ÿ-]{1,24})/g)) {
        if (!known.has((m[1] ?? '').toLowerCase())) unknown.push(`!${m[1] ?? ''} em ${key}`);
      }
    }
    assert.deepEqual(unknown, []);
  });

  it('todo bloco command.<nome> de tradução corresponde a uma pasta de comando', () => {
    const folders = new Set(readdirSync(join(ROOT, 'src/modules/commands')));
    // `health` e `config` são usados por plugins/menus fora de uma pasta com esse nome.
    // `info` é usado pelo comando `ping` (command.info.response).
    const OUTSIDE_FOLDERS = new Set(['health', 'config', 'info']);
    const orphan = Object.keys(JSON.parse(read(join(ROOT, 'locales/pt-BR.json'))).command as object)
      .filter((ns) => !folders.has(ns) && !OUTSIDE_FOLDERS.has(ns));
    assert.deepEqual(orphan, []);
  });
});

describe('auditoria: plugins e serviços', () => {
  it('todo serviço pedido por ID é de um plugin que existe', () => {
    // Exemplo na documentação de BasePlugin, não é um pedido real.
    const DOC_EXAMPLES = new Set(['iris/ping']);
    const missing: string[] = [];
    for (const file of SRC) {
      for (const m of read(file).matchAll(/(?:serviceOrNull|service|get|getOrNull)(?:<[^>(]*>)?\(\s*'(iris\/[a-z-]+)'/g)) {
        const id = m[1] ?? '';
        if (!pluginIds.has(id) && !extraServiceIds.has(id) && !DOC_EXAMPLES.has(id)) missing.push(`${id} em ${rel(file)}`);
      }
      for (const m of read(file).matchAll(/dependencies:\s*\[([^\]]*)\]/g)) {
        for (const d of (m[1] ?? '').matchAll(/'(iris\/[a-z-]+)'/g)) {
          if (!pluginIds.has(d[1] ?? '')) missing.push(`dependência ${d[1] ?? ''} em ${rel(file)}`);
        }
      }
    }
    assert.deepEqual(missing, []);
  });

  it('toda classe de plugin é registrada no bootstrap (senão o plugin nunca roda)', () => {
    const registered = new Set([...read(join(ROOT, 'src/bootstrap.ts')).matchAll(/\.register\(new (\w+)\(/g)].map((m) => m[1] ?? ''));
    // MessageGuard: só métodos estáticos, importado diretamente pelo dispatcher, leveling e events.
    const STATIC_ONLY = new Set(['MessageGuard']);
    const never = [...pluginClasses.keys()].filter((c) => !registered.has(c) && !STATIC_ONLY.has(c));
    assert.deepEqual(never, [], 'classes declaradas e nunca registradas');
    const ghosts = [...registered].filter((c) => !pluginClasses.has(c));
    assert.deepEqual(ghosts, [], 'register() de classe que não existe');
  });
});

describe('auditoria: registro de comandos', () => {
  it('todo place aponta para um arquivo existente, sem alias repetido', () => {
    const missing = registry.filter((e) => !existsSync(join(ROOT, 'src/modules/commands', e.place.replace(/\.js$/, '.ts')))).map((e) => `${e.name} → ${e.place}`);
    assert.deepEqual(missing, []);
    const seen = new Map<string, string>();
    const dupes: string[] = [];
    for (const e of registry) for (const a of e.alias) { if (seen.has(a)) dupes.push(`${a}: ${seen.get(a) ?? ''} e ${e.name}`); seen.set(a, e.name); }
    assert.deepEqual(dupes, []);
  });

  it('toda pasta de comando tem entrada no registro (senão o comando é inalcançável)', () => {
    const used = new Set(registry.map((e) => /^\.\/([^/]+)\//.exec(e.place)?.[1] ?? ''));
    const folders = readdirSync(join(ROOT, 'src/modules/commands')).filter((n) => statSync(join(ROOT, 'src/modules/commands', n)).isDirectory() && n !== 'registry');
    assert.deepEqual(folders.filter((f) => !used.has(f)), []);
  });

  it('todo comando registrado tem um módulo com handler e meta', () => {
    const broken: string[] = [];
    for (const e of registry) {
      const text = read(join(ROOT, 'src/modules/commands', e.place.replace(/\.js$/, '.ts')));
      if (!/\bhandler\b/.test(text) || !/\bmeta\b/.test(text)) broken.push(e.name);
    }
    assert.deepEqual(broken, []);
  });
});

describe('auditoria: configuração', () => {
  it('toda chave lida por rawConfig.get existe no config.example.json, ou está documentada na Wiki', () => {
    const example = JSON.parse(read(join(ROOT, 'databases/config.example.json'))) as Record<string, unknown>;
    // dynamicCommands.*: documentadas em docs/wiki/Comandos-Dinamicos.md (e a chave extra geraria aviso no boot).
    // updateChecker.*: nome antigo, ainda aceito como reserva pelo plugin (o atual é plugins["iris/update-checker"]).
    const DOCUMENTED_ELSEWHERE = new Set(['dynamicCommands', 'updateChecker']);
    const unknown: string[] = [];
    for (const file of SRC) {
      for (const m of read(file).matchAll(/rawConfig\.get(?:<[^>]*>)?\(\s*'([A-Za-z0-9_.]+)'/g)) {
        const top = (m[1] ?? '').split('.')[0] ?? '';
        if (!(top in example) && !DOCUMENTED_ELSEWHERE.has(top)) unknown.push(`${m[1] ?? ''} em ${rel(file)}`);
      }
    }
    assert.deepEqual(unknown, []);
  });

  it('os blocos plugins["iris/..."] do exemplo pertencem a plugins que existem', () => {
    const example = JSON.parse(read(join(ROOT, 'databases/config.example.json'))) as { plugins: Record<string, unknown> };
    assert.deepEqual(Object.keys(example.plugins).filter((id) => !pluginIds.has(id)), []);
  });

  it('o contexto real do Kernel entrega ctx.config vazio: plugins novos devem usar pluginSettings()', () => {
    // scope('<id>') não enxerga as chaves 'plugins.<id>.*'.
    const kernel = read(join(ROOT, 'src/core/kernel.ts'));
    assert.match(kernel, /config:\s+this\.#deps\.config\.scope\(pluginId\)/);
    const offenders = SRC.filter((f) => /plugins\/(ai|update-checker|watchdog)\/index\.ts$/.test(f) && !read(f).includes('pluginSettings('));
    assert.deepEqual(offenders.map(rel), []);
  });
});
