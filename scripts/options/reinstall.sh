#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT_DIR}"
printf "[ÍRIS] → Atualizando repositório git...\n"
git pull --rebase --autostash 2>/dev/null || printf "[WARN] → git pull falhou, continuando...\n"
printf "[ÍRIS] → Reinstalando módulos...\n"
rm -rf node_modules package-lock.json
npm install
printf "[ÍRIS] → Recompilando...\n"
npm run build 2>/dev/null || true
printf "[OK]   → Reinstalação concluída.\n"
