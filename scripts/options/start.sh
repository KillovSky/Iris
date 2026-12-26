#!/usr/bin/env bash
# =============================================================================
# start.sh - Inicia a Íris em diferentes modos
#
# Modos:
#   normal    → npm start
#   dev       → tsx --watch (desenvolvimento, hot-reload)
#   hide      → produção em segundo plano (nohup)
#   pm2hide   → PM2 sem monitor
#   pm2show   → PM2 com monitor
#   autoreboot→ loop de reinicialização automática
# =============================================================================
set -Eeuo pipefail
IFS=$'\n\t'

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT_DIR}"

mode="${1:-normal}"

has_node_modules() { [[ -d "node_modules" ]]; }
has_dist()         { [[ -f "dist/iris.js" ]]; }
has_pm2()          { command -v pm2 &>/dev/null; }

iris() { printf "[ÍRIS] → %s\n" "$*"; }
err()  { printf "[ERR]  → %s\n" "$*" >&2; exit 1; }

if ! has_node_modules; then
  iris "Módulos não instalados. Instalando..."
  npm install
fi

case "$mode" in
  normal)
    if ! has_dist; then
      iris "Build não encontrado. Compilando..."
      npm run build
    fi
    iris "Iniciando normalmente."
    npm start
    ;;

  dev)
    iris "Iniciando em modo desenvolvimento (hot-reload via tsx)."
    node --import tsx/esm --watch src/iris.ts
    ;;

  hide)
    if ! has_dist; then
      iris "Compilando antes de iniciar em segundo plano..."
      npm run build
    fi
    iris "Iniciando em segundo plano (nohup)."
    nohup npm start > /dev/null 2>&1 &
    iris "PID: $!"
    ;;

  pm2hide)
    has_pm2 || err "PM2 não encontrado. Execute: bash scripts/options/pm2.sh install"
    if ! has_dist; then npm run build; fi
    pm2 start dist/iris.js --name iris --cron-restart="0 */6 * * *" > /dev/null 2>&1
    iris "Iniciado com PM2 em modo silencioso."
    ;;

  pm2show)
    has_pm2 || err "PM2 não encontrado. Execute: bash scripts/options/pm2.sh install"
    if ! has_dist; then npm run build; fi
    pm2 start dist/iris.js --name iris --cron-restart="0 */6 * * *" && pm2 monit
    ;;

  autoreboot)
    iris "Iniciando com reinicialização automática (Ctrl+C para parar)."
    if ! has_dist; then npm run build; fi
    while true; do
      npm start || true
      iris "Processo encerrado. Reiniciando em 3s..."
      sleep 3
    done
    ;;

  *)
    printf "Modo desconhecido: %s\n" "$mode" >&2
    printf "Modos disponíveis: normal, dev, hide, pm2hide, pm2show, autoreboot\n" >&2
    exit 1
    ;;
esac
