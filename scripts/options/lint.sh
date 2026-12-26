#!/usr/bin/env bash
# =============================================================================
# lint.sh - Verifica estilo de código com ESLint
#
# Existia como `npm run lint` mas não estava exposto no Toolbox CLI.
# =============================================================================
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT_DIR}"

printf "[ÍRIS] → Verificando estilo de código (eslint)...\n"
if npx eslint src/; then
  printf "[OK]   → Nenhum problema de lint encontrado.\n"
else
  printf "[ERR]  → Problemas de lint encontrados acima.\n" >&2
  exit 1
fi
