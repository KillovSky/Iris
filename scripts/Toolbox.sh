#!/usr/bin/env bash
# =============================================================================
# Toolbox.sh - CLI de gerenciamento da Íris Core v2.0
#
# Uso:
#   bash scripts/Toolbox.sh              → menu interativo
#   bash scripts/Toolbox.sh <número>      → executa a opção diretamente
#   bash scripts/Toolbox.sh <nome>        → executa pelo nome (ex.: start, dev, test)
#   bash scripts/Toolbox.sh --list        → lista todas as opções (número + nome)
#   bash scripts/Toolbox.sh --help        → esta ajuda
#
# Compatibilidade: bash >= 4.0, Linux, macOS, Git Bash (Windows)
# =============================================================================

set -Eeuo pipefail
IFS=$'\n\t'

# Localização da raiz do projeto
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

# Cores ANSI (desativadas automaticamente em pipes e TTYs sem suporte)
if [[ -t 1 ]] && command -v tput &>/dev/null && tput colors &>/dev/null; then
  C_RESET='\033[0m'
  C_IRIS='\033[38;5;117m'   # ciano suave - cor da Íris
  C_OK='\033[38;5;82m'      # verde
  C_WARN='\033[38;5;214m'   # laranja
  C_ERR='\033[38;5;196m'    # vermelho
  C_DIM='\033[2m'
  C_BOLD='\033[1m'
else
  C_RESET=''; C_IRIS=''; C_OK=''; C_WARN=''; C_ERR=''; C_DIM=''; C_BOLD=''
fi

iris()  { printf "${C_IRIS}[ÍRIS]${C_RESET} → %s\n" "$*"; }
ok()    { printf "${C_OK}[OK]${C_RESET}   → %s\n" "$*"; }
warn()  { printf "${C_WARN}[WARN]${C_RESET} → %s\n" "$*"; }
err()   { printf "${C_ERR}[ERR]${C_RESET}  → %s\n" "$*" >&2; }
dim()   { printf "${C_DIM}%s${C_RESET}\n" "$*"; }

# Fonte única de verdade: id|nome|comando|descrição
# id:        número exibido no menu interativo
# nome:      alias para invocação direta (bash Toolbox.sh <nome>)
# comando:   caminho do script + argumentos, executado como array (sem eval)
# descrição: texto exibido no menu e em --list
MENU=(
  "1|stop|scripts/options/stop.sh node|Encerrar processo Node.js"
  "2|start|scripts/options/start.sh normal|Iniciar normalmente (npm start)"
  "3|dev|scripts/options/start.sh dev|Iniciar em modo desenvolvimento (hot-reload)"
  "4|hide|scripts/options/start.sh hide|Iniciar em segundo plano"
  "5|pm2|scripts/options/start.sh pm2hide|Iniciar com PM2 (silencioso)"
  "6|pm2-monit|scripts/options/start.sh pm2show|Iniciar com PM2 + monitor"
  "7|pm2-stop|scripts/options/stop.sh pm2|Parar Íris no PM2"
  "8|autoreboot|scripts/options/start.sh autoreboot|Iniciar com reinicialização automática"
  "9|custom|scripts/options/custom.sh|Executar comando personalizado"
  "10|update|scripts/options/modules.sh update|Atualizar módulos npm"
  "11|install|scripts/options/modules.sh install|Instalar módulos npm"
  "12|disconnect|scripts/options/disconnect.sh|Deletar sessão do WhatsApp"
  "13|reinstall|scripts/options/reinstall.sh|Reinstalar / atualizar a Íris"
  "14|requirements|scripts/options/requirements.sh|Instruções de pré-requisitos do sistema"
  "15|pm2-install|scripts/options/pm2.sh install|Instalar PM2"
  "16|build|scripts/options/build.sh|Compilar TypeScript (build)"
  "17|typecheck|scripts/options/typecheck.sh|Verificar tipos TypeScript"
  "18|test|scripts/options/test.sh|Executar testes"
  "19|lint|scripts/options/lint.sh|Verificar estilo de código (eslint)"
  "20|doctor|scripts/options/doctor.sh|Diagnóstico do registro de comandos"
  "21|plugins|scripts/others/plugins.sh|Gerenciador de plugins"
)

# Resolve um id numérico OU nome para a linha correspondente do MENU
resolve_entry() {
  local key="$1" row
  for row in "${MENU[@]}"; do
    IFS='|' read -r id name _ _ <<<"$row"
    if [[ "$key" == "$id" || "$key" == "$name" ]]; then
      printf '%s\n' "$row"
      return 0
    fi
  done
  return 1
}

# Verificar instalação
check_install() {
  [[ -f "package.json" && -f "tsconfig.json" ]] && return 0
  return 1
}

check_tooling() {
  command -v node &>/dev/null || { err "Node.js não encontrado no PATH."; return 1; }
  command -v npm  &>/dev/null || { err "npm não encontrado no PATH.";      return 1; }
  return 0
}

# Ajuda / listagem
show_help() {
  iris "Íris Core v2.0 - Toolbox CLI"
  printf "\n"
  printf "Uso:\n"
  printf "  bash scripts/Toolbox.sh              menu interativo\n"
  printf "  bash scripts/Toolbox.sh <número|nome> executa uma opção direto\n"
  printf "  bash scripts/Toolbox.sh --list        lista todas as opções\n"
  printf "  bash scripts/Toolbox.sh --help        esta ajuda\n"
  printf "\n"
  printf "Exemplos:\n"
  printf "  bash scripts/Toolbox.sh dev\n"
  printf "  bash scripts/Toolbox.sh 18            ${C_DIM}# equivalente a 'test'${C_RESET}\n"
  printf "  npm run cli -- doctor                 ${C_DIM}# via npm${C_RESET}\n"
}

show_list() {
  local row
  printf "%-4s %-14s %s\n" "ID" "NOME" "DESCRIÇÃO"
  for row in "${MENU[@]}"; do
    IFS='|' read -r id name _ desc <<<"$row"
    printf "%-4s %-14s %s\n" "$id" "$name" "$desc"
  done
}

# Executar opção
execute_option() {
  local key="$1" row cmdline

  if [[ "$key" == "q" || "$key" == "Q" || "$key" == "quit" || "$key" == "exit" ]]; then
    iris "Até logo!"
    exit 0
  fi
  if [[ "$key" == "0" || "$key" == "menu" ]]; then
    return 0
  fi

  if ! row="$(resolve_entry "$key")"; then
    err "Opção inválida: $key"
    dim  "Use --list para ver todas as opções disponíveis."
    return 1
  fi

  IFS='|' read -r _ _ cmdline _ <<<"$row"

  # Executa como array (não via eval) - evita reinterpretação de shell
  # metacaracteres em argumentos e é a forma recomendada de rodar comandos
  # construídos dinamicamente em bash.
  # shellcheck disable=SC2086
  read -r -a cmd_array <<<"$cmdline"

  if [[ ! -f "${cmd_array[0]}" ]]; then
    err "Script não encontrado: ${cmd_array[0]}"
    err "A instalação da Íris pode estar corrompida ou incompleta."
    return 1
  fi

  printf "\n"
  bash "${cmd_array[@]}"
  local rc=$?
  printf "\n"
  return "$rc"
}

# Exibir menu
show_menu() {
  clear || true
  printf "\n"
  iris "Íris Core v2.0 - Coffee"
  dim "$(node -v 2>/dev/null || echo '(node não encontrado)') | $(uname -s)"
  printf "\n"

  local row
  for row in "${MENU[@]}"; do
    IFS='|' read -r id _ _ desc <<<"$row"
    printf "  %-3s %s\n" "${id}." "$desc"
  done
  printf "  %-3s %s\n" "0." "Reabrir este menu"
  printf "  %-3s %s\n" "q." "Sair"

  printf "\n"
  read -rp "$(printf "${C_IRIS}→${C_RESET} Opção (número ou nome, --list para ver nomes): ")" choice
  execute_option "$choice"
}

# Entry point
if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  show_help
  exit 0
fi
if [[ "${1:-}" == "--list" ]]; then
  show_list
  exit 0
fi

if ! check_install; then
  warn "package.json ou tsconfig.json não encontrado."
  warn "Certifique-se de executar este script da raiz do projeto Íris."
  err  "Abortando."
  exit 1
fi

check_tooling || exit 1

# Execução direta: bash Toolbox.sh 2   |   bash Toolbox.sh dev
if [[ $# -gt 0 ]]; then
  execute_option "$1"
  exit $?
fi

# Menu interativo
while true; do
  show_menu
done
