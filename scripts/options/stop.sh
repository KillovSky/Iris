#!/usr/bin/env bash
# =============================================================================
# stop.sh - Encerra a Íris
#
# Uso: ./stop.sh [pm2]
#   (sem argumento) → mata processos node da Íris via pkill/taskkill
#   pm2             → para via PM2
# =============================================================================
set -Eeuo pipefail
IFS=$'\n\t'

iris() { printf "[ÍRIS] → %s\n" "$*"; }
err()  { printf "[ERR]  → %s\n" "$*" >&2; }

mode="${1:-node}"

if [[ "$mode" == "pm2" ]]; then
  if command -v pm2 &>/dev/null; then
    pm2 stop iris && iris "Íris parada no PM2."
  else
    err "PM2 não encontrado."
    exit 1
  fi
  exit 0
fi

# Mata processos Node.js da Íris (cross-platform)
OS="$(uname -s)"
case "$OS" in
  Linux*|Darwin*)
    # Tenta matar pelo padrão específico da Íris primeiro
    pkill -f 'node.*dist/index' 2>/dev/null \
      || pkill -f 'tsx.*src/index' 2>/dev/null \
      || killall node 2>/dev/null \
      || true
    ;;
  CYGWIN*|MINGW*|MSYS*)
    taskkill //F //IM node.exe 2>/dev/null || true
    ;;
  *)
    err "Sistema operacional não suportado para parada automática: $OS"
    exit 1
    ;;
esac

iris "Processos Node.js encerrados."
