#!/usr/bin/env bash
# =============================================================================
# requirements.sh - Exibe instruções de instalação de pré-requisitos
# Detecta o SO automaticamente e exibe os comandos corretos.
# =============================================================================
set -Eeuo pipefail
IFS=$'\n\t'

iris() { printf "[ÍRIS] → %s\n" "$*"; }
title() { printf "\n\033[1m%s\033[0m\n" "$*"; }
cmd()   { printf "  \033[36m%s\033[0m\n" "$*"; }

# Detectar SO
OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
case "$OS" in
  msys*|mingw*|cygwin*) OS="windows" ;;
  linux*)               OS="linux" ;;
  darwin*)              OS="macos" ;;
  freebsd*)             OS="freebsd" ;;
  *)                    OS="unknown" ;;
esac

iris "Sistema detectado: $OS"
iris "AVISO: Este script é informativo. Instale manualmente conforme seu ambiente."

case "$OS" in
  linux)
    title "Node.js (via NodeSource - recomendado)"
    cmd "curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -"
    cmd "sudo apt-get install -y nodejs"
    title "Dependências do sistema"
    cmd "sudo apt-get install -y git sqlite3 python3 make g++ zip unzip curl"
    title "PM2 (opcional - para produção)"
    cmd "npm install -g pm2"
    title "Verificar instalação"
    cmd "node -v && npm -v && git --version"
    ;;
  macos)
    title "Homebrew (gerenciador de pacotes)"
    cmd "/bin/bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\""
    title "Node.js"
    cmd "brew install node"
    title "Dependências"
    cmd "brew install git sqlite python@3"
    title "PM2 (opcional)"
    cmd "npm install -g pm2"
    ;;
  windows)
    title "Node.js v20.19.0 (versão estável para Windows)"
    cmd "https://nodejs.org/en/download → baixar o instalador .msi v20.19.0"
    iris "IMPORTANTE: Use Node.js 20.19.0 no Windows (canvas/sharp requerem esta versão)."
    title "Git + Git Bash (necessário para scripts .sh)"
    cmd "https://git-scm.com/download/win"
    title "Python (para módulos nativos)"
    cmd "https://www.python.org/downloads/windows/"
    iris "Marque 'Add Python to PATH' durante a instalação."
    ;;
  freebsd)
    title "FreeBSD"
    cmd "pkg install node npm git sqlite3 python311"
    ;;
  *)
    iris "SO não reconhecido. Instale manualmente: Node.js ≥ 20, git, sqlite3, python3."
    ;;
esac

printf "\n"
iris "Após instalar, volte ao Toolbox e execute a opção 10 (instalar módulos)."
