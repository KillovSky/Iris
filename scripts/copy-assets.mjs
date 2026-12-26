// Copia para `dist/` os arquivos de `src/` que o tsc não processa (imagens dos memes, dados em
// JSON, fontes).

import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root    = join(dirname(fileURLToPath(import.meta.url)), '..');
const source  = join(root, 'src');
const targets = ['dist', join('dist', 'cjs')].map((t) => join(root, t)).filter((t) => existsSync(t));

const ASSET_EXTENSIONS = new Set(['.json', '.jpg', '.jpeg', '.png', '.gif', '.webp', '.ttf', '.otf', '.woff', '.woff2']);
// O painel web é servido direto de `src/plugins/terminal/public` (ver Dockerfile).
const SKIP = [join('plugins', 'terminal', 'public')];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (SKIP.some((s) => relative(source, full).startsWith(s))) continue;
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (ASSET_EXTENSIONS.has(extname(name).toLowerCase())) yield full;
  }
}

let copied = 0;
for (const file of walk(source)) {
  for (const target of targets) {
    const destination = join(target, relative(source, file));
    mkdirSync(dirname(destination), { recursive: true });
    cpSync(file, destination);
  }
  copied++;
}
console.log(`copy-assets: ${String(copied)} arquivo(s) para ${targets.map((t) => relative(root, t)).join(', ') || '(nenhum destino)'}`);
