#!/usr/bin/env bash
set -Eeuo pipefail
cmd="${1:-install}"
if [[ "$cmd" == "install" ]]; then
  if command -v pm2 &>/dev/null; then
    printf "[ÍRIS] → PM2 já está instalado: $(pm2 -v)\n"
  else
    printf "[ÍRIS] → Instalando PM2 globalmente...\n"
    npm install -g pm2
    printf "[OK]   → PM2 instalado.\n"
  fi
fi
