#!/usr/bin/env bash
# =============================================================================
# build.sh - Compila o TypeScript da Íris (ESM + CJS)
# =============================================================================
set -Eeuo pipefail
IFS=$'\n\t'

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT_DIR}"

iris() { printf "[ÍRIS] → %s\n" "$*"; }

iris "Limpando dist/ anterior..."
node --eval "import('fs').then(fs => fs.default.rmSync('dist', { recursive: true, force: true }))" 2>/dev/null || rm -rf dist

iris "Compilando ESM..."
npx tsc --project tsconfig.json

iris "Compilando CJS..."
npx tsc --project tsconfig.cjs.json 2>/dev/null || iris "(CJS ignorado - tsconfig.cjs.json opcional)"

iris "Build concluído. Artefatos em: dist/"
