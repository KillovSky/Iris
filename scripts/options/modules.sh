#!/usr/bin/env bash
# =============================================================================
# modules.sh - Gerencia dependências npm
#
# Uso:
#   ./modules.sh install   → npm install
#   ./modules.sh update    → npm update
#   ./modules.sh clean     → remove node_modules e reinstala
# =============================================================================
set -Eeuo pipefail
IFS=$'\n\t'

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT_DIR}"

iris() { printf "[ÍRIS] → %s\n" "$*"; }
err()  { printf "[ERR]  → %s\n" "$*" >&2; exit 1; }

cmd="${1:-install}"

case "$cmd" in
  install)
    iris "Instalando módulos npm..."
    npm install
    iris "Módulos instalados com sucesso."
    ;;
  update)
    iris "Atualizando módulos npm..."
    npm update
    iris "Módulos atualizados."
    ;;
  clean)
    iris "Removendo node_modules..."
    rm -rf node_modules package-lock.json
    iris "Reinstalando do zero..."
    npm install
    iris "Instalação limpa concluída."
    ;;
  *)
    err "Comando desconhecido: $cmd  (use: install | update | clean)"
    ;;
esac
