// O canvacord 6.0.4 usa `fromBuffer`, removido nas versões corrigidas do file-type
// (GHSA-5v7r-6r5c-r473). Este patch de pós-instalação troca pela API atual.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
let dist;
try {
  dist = dirname(require.resolve('canvacord'));
} catch {
  process.exit(0); // canvacord não instalado
}
for (const name of existsSync(dist) ? readdirSync(dist) : []) {
  if (!/\.(c|m)?js$/.test(name)) continue;
  const file = join(dist, name);
  const code = readFileSync(file, 'utf8');
  const patched = code
    .replace(/\bfileType\.fromBuffer\(/g, 'fileType.fileTypeFromBuffer(')
    .replace(/\bfileType\.default\.fromBuffer\(/g, 'fileType.default.fileTypeFromBuffer(');
  if (patched !== code) writeFileSync(file, patched);
}
