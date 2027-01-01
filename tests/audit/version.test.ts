// A versão é repetida em páginas, documentos e plugins: todos precisam acompanhar o package.json.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf-8');
const { version } = JSON.parse(read('package.json')) as { version: string };

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});

describe('auditoria: versão', () => {
  const REFERENCES: readonly [file: string, pattern: RegExp][] = [
    ['CITATION.cff',                                     /^version: "([\d.]+)"/gm],
    ['README.md',                                        /Core v([\d.]+)/g],
    ['databases/config.example.json',                    /Íris v([\d.]+)/g],
    ['docs/wiki/Home.md',                                /Core v([\d.]+)/g],
    ['src/bootstrap.ts',                                 /(?:banner\(|version: )'([\d.]+)'/g],
    ['src/core/display.ts',                              /#version\s+= '([\d.]+)'/g],
    ['src/plugins/terminal/public/pages/home.html',      /\bv([23]\.\d+\.\d+)/g],
    ['src/plugins/terminal/public/pages/login.html',     /\bv([23]\.\d+\.\d+)/g],
    ['src/plugins/terminal/public/pages/api-docs.html',  /\bv([23]\.\d+\.\d+)/g],
  ];

  it('páginas, documentos e boot mostram a versão do package.json', () => {
    for (const [file, pattern] of REFERENCES) {
      const found = [...read(file).matchAll(pattern)].map((match) => match[1]);
      assert.ok(found.length > 0, `${file}: nenhuma versão encontrada`);
      assert.deepEqual(found.filter((value) => value !== version), [], file);
    }
  });

  it('os plugins internos declaram a versão do package.json', () => {
    const outdated = walk(join(ROOT, 'src/plugins'))
      .filter((file) => file.endsWith('.ts'))
      .flatMap((file) => [...readFileSync(file, 'utf-8').matchAll(/id:\s*'(iris\/[\w-]+)',\s*version:\s*'([\d.]+)'/g)]
        .filter((match) => match[2] !== version)
        .map((match) => `${match[1] ?? ''} ${match[2] ?? ''} em ${relative(ROOT, file)}`));
    assert.deepEqual(outdated, []);
  });
});
