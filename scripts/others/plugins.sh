#!/usr/bin/env bash
# =============================================================================
#  plugins.sh - Gerenciador de Plugins para Projetos KillovSky
# =============================================================================
#
#  Descrição:
#    Gerencia plugins de terceiros de forma semelhante ao APT, com suporte a
#    instalação, atualização, remoção, listagem e pesquisa de plugins.
#
#  Uso:
#    ./plugins.sh <comando> [pacote] [flags]
#
#  Comandos:
#    update              Sincroniza o repositório de plugins com o remoto
#    install [pkg]       Instala um plugin (modo interativo se pkg omitido)
#    upgrade [pkg]       Atualiza plugin(s) - todos se pkg omitido
#    remove  <pkg>       Remove um plugin instalado
#    list                Lista todos os plugins instalados
#    search  <termo>     Pesquisa plugins disponíveis no repositório
#    info    <pkg>       Exibe informações detalhadas de um plugin
#
#  Formato de pacote:
#    bot@dev@comando[@versão]
#    Exemplos:
#      iris@killovsky@antilink@latest
#      iris@killovsky@antilink@v2.1.0
#
#  Flags globais (podem ser usadas com qualquer comando):
#    -y, --yes           Confirma automaticamente todos os prompts interativos
#    -f, --force         Força operação mesmo que repositório seja recente
#    -s, --silent        Suprime a saída colorida no terminal (só grava no log)
#        --dry-run       Simula todas as operações sem executar mudanças reais
#        --no-color      Desativa ANSI (útil em pipes, CI/CD, ou TTYs sem suporte)
#    -h, --help          Exibe ajuda resumida e sai
#        --help-full     Exibe esta documentação completa e sai
#        --version       Exibe a versão do script e sai
#
#  Dependências obrigatórias:
#    bash >= 4.0, git, jq, unzip
#
#  Instalação de dependências:
#    jq:    Linux → sudo apt install jq
#           macOS → brew install jq
#           Windows → https://jqlang.github.io/jq/download
#    git:   Linux → sudo apt install git
#           macOS → brew install git
#           Windows → https://git-scm.com/downloads
#    unzip: Linux → sudo apt install unzip
#           macOS → brew install unzip (ou já incluso)
#
#  Autor:   KillovSky
#  Licença: MIT
#  Versão:  2.0.0
# =============================================================================

# -----------------------------------------------------------------------------
# MODO ESTRITO - falha imediata em erros, variáveis não declaradas e pipes
# O trap ERR fornece contexto detalhado antes de sair.
# -----------------------------------------------------------------------------
set -Eeuo pipefail
IFS=$'\n\t'

# =============================================================================
# SEÇÃO 1 - CONSTANTES E CONFIGURAÇÃO
# =============================================================================

# @const SCRIPT_VERSION  Versão semântica do script
# @const SCRIPT_NAME     Nome canônico do script (sem caminho)
# @const SCRIPT_DIR      Diretório real do script (resolve symlinks)
readonly SCRIPT_VERSION='2.0.0'
readonly SCRIPT_NAME="${BASH_SOURCE[0]##*/}"
readonly SCRIPT_DIR="$(cd "$(dirname "$(realpath "${BASH_SOURCE[0]}")")" && pwd)"

# @const REPO_DIR          Diretório local do repositório de plugins
# @const REPO_URL          URL do repositório remoto
# @const LOG_FILE          Arquivo de log de operações
# @const INSTALLED_FILE    Registro persistente de pacotes instalados
# @const LOCK_FILE         Arquivo de trava para execução exclusiva
# @const UPDATE_THRESHOLD  Intervalo mínimo entre updates automáticos (segundos)
readonly REPO_DIR="${SCRIPT_DIR}/Plugins"
readonly REPO_URL='https://github.com/KillovSky/Plugins.git'
readonly LOG_FILE="${SCRIPT_DIR}/package_manager.log"
readonly INSTALLED_FILE="${SCRIPT_DIR}/installed_packages.log"
readonly LOCK_FILE="/tmp/${SCRIPT_NAME%.sh}.lock"
readonly UPDATE_THRESHOLD=86400   # 24 horas

# =============================================================================
# SEÇÃO 2 - FLAGS GLOBAIS (todas inicializadas aqui, parseadas depois)
# =============================================================================

# @global SILENT    true → omite saída colorida, só grava em LOG_FILE
# @global DRY_RUN   true → simula operações sem executar mudanças
# @global NO_COLOR  true → desabilita ANSI escape codes
# @global FORCE_YES true → confirma todos os prompts automaticamente
# @global FORCE_UPD true → força git pull/clone mesmo que recente
SILENT=false
DRY_RUN=false
NO_COLOR=false
FORCE_YES=false
FORCE_UPD=false

# =============================================================================
# SEÇÃO 3 - CORES E ESTILOS ANSI
# =============================================================================

# Detecta suporte a cores: desativa se: NO_COLOR está set, stdout não é TTY,
# variável de ambiente NO_COLOR existe, ou terminal não suporta cores.
_setup_colors() {
    if [[ "${NO_COLOR}" == true || ! -t 1 || "${TERM:-}" == 'dumb' || -n "${NO_COLOR+x}" ]]; then
        CLR_RESET='' CLR_BOLD=''
        CLR_INFO='' CLR_SUCCESS='' CLR_ERROR='' CLR_WARN='' CLR_DIM=''
        CLR_CYAN='' CLR_MAGENTA='' CLR_WHITE=''
    else
        CLR_RESET='\033[0m'
        CLR_BOLD='\033[1m'
        CLR_DIM='\033[2m'
        CLR_INFO='\033[1;34m'       # Azul brilhante  → INFO
        CLR_SUCCESS='\033[1;32m'    # Verde brilhante  → SUCCESS
        CLR_ERROR='\033[1;31m'      # Vermelho brilhante → ERROR
        CLR_WARN='\033[1;33m'       # Amarelo brilhante → WARN
        CLR_CYAN='\033[1;36m'       # Ciano             → destaque
        CLR_MAGENTA='\033[1;35m'    # Magenta           → prompt raiz
        CLR_WHITE='\033[1;37m'      # Branco brilhante → código
    fi
}
_setup_colors

# =============================================================================
# SEÇÃO 4 - TRATAMENTO DE ERROS E SINAIS
# =============================================================================

# @description Handler global de erros. Chamado automaticamente pelo trap ERR.
#              Exibe arquivo, linha e comando que falhou antes de sair.
# @internal
_on_error() {
    local exit_code=$?
    local line_no="${1:-?}"
    local command="${BASH_COMMAND:-?}"
    printf "${CLR_ERROR}[ERRO FATAL]${CLR_RESET} Linha %s → %s (saída: %s)\n" \
        "$line_no" "$command" "$exit_code" >&2
    _release_lock
    exit "$exit_code"
}
trap '_on_error ${LINENO}' ERR

# @description Handler de interrupção (Ctrl+C / SIGTERM).
#              Limpa recursos e sai com código 130.
# @internal
_on_interrupt() {
    printf "\n${CLR_WARN}[INTERROMPIDO]${CLR_RESET} Operação cancelada pelo usuário.\n" >&2
    _release_lock
    exit 130
}
trap '_on_interrupt' INT TERM

# =============================================================================
# SEÇÃO 5 - LOCK FILE (exclusão mútua)
# =============================================================================

# @description Adquire lock exclusivo para evitar execuções paralelas.
#              Grava o PID atual no LOCK_FILE. Falha se já existir e processo ativo.
# @exitcode 0 Lock adquirido com sucesso
# @exitcode 1 Outra instância já está em execução
_acquire_lock() {
    if [[ -f "${LOCK_FILE}" ]]; then
        local existing_pid
        existing_pid=$(<"${LOCK_FILE}")
        if kill -0 "${existing_pid}" 2>/dev/null; then
            log_action "Outra instância já está em execução (PID ${existing_pid})." 'ERROR'
            exit 1
        fi
        # PID morto - lock stale, remove e continua
        rm -f "${LOCK_FILE}"
    fi
    printf '%d\n' "$$" > "${LOCK_FILE}"
}

# @description Libera o lock file se pertencer ao processo atual.
# @internal
_release_lock() {
    if [[ -f "${LOCK_FILE}" ]]; then
        local lock_pid
        lock_pid=$(<"${LOCK_FILE}")
        [[ "${lock_pid}" == "$$" ]] && rm -f "${LOCK_FILE}"
    fi
}

# =============================================================================
# SEÇÃO 6 - LOGGING
# =============================================================================

# @description Registra uma mensagem no LOG_FILE e exibe no terminal com cores.
#
# @arg $1  string  Mensagem a registrar
# @arg $2  string  (opcional) Tipo: INFO | SUCCESS | ERROR | WARN  (padrão: INFO)
#
# @stdout  Mensagem colorida com timestamp (exceto se SILENT=true)
# @logfile Sempre grava em LOG_FILE sem códigos ANSI
#
# @example
#   log_action "Repositório atualizado." "SUCCESS"
#   log_action "Arquivo não encontrado." "ERROR"
log_action() {
    local message="${1:-}"
    local log_type="${2:-INFO}"
    local timestamp
    timestamp="$(date '+%Y-%m-%d %H:%M:%S')"
    local plain_line="${timestamp} - ${log_type}: ${message}"

    # Seleciona cor com base no tipo
    local color
    case "${log_type}" in
        INFO)    color="${CLR_INFO}"    ;;
        SUCCESS) color="${CLR_SUCCESS}" ;;
        ERROR)   color="${CLR_ERROR}"   ;;
        WARN)    color="${CLR_WARN}"    ;;
        *)       color="${CLR_RESET}"   ;;
    esac

    # Exibe no terminal apenas se não estiver em modo silencioso
    if [[ "${SILENT}" == false ]]; then
        printf "${color}%s${CLR_RESET}\n" "${plain_line}"
    fi

    # Sempre grava no log (sem ANSI, sem problema com greps futuros)
    printf '%s\n' "${plain_line}" >> "${LOG_FILE}"
}

# =============================================================================
# SEÇÃO 7 - BARRA DE PROGRESSO
# =============================================================================

# @description Exibe um spinner animado enquanto um processo em segundo plano
#              está ativo. Aguarda o processo terminar antes de retornar.
#
# @arg $1  integer  PID do processo a monitorar
# @arg $2  number   (opcional) Intervalo entre frames em segundos (padrão: 0.1)
# @arg $3  string   (opcional) Sequência de frames (padrão: ⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏)
#
# @stdout  Spinner inline que se apaga ao término
# @exitcode 0  Processo concluído normalmente
# @exitcode 1  PID inválido ou processo não encontrado
#
# @example
#   git clone --quiet "$url" "$dir" &
#   progress_bar $! 0.1
progress_bar() {
    local pid="${1:-}"
    local delay="${2:-0.1}"
    local frames="${3:-'⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'}"
    local frame_len="${#frames}"
    local idx=0

    # Valida PID
    if [[ -z "${pid}" ]] || ! kill -0 "${pid}" 2>/dev/null; then
        log_action "progress_bar: PID '${pid}' inválido ou processo já encerrado." 'WARN'
        return 1
    fi

    # Valida delay (número com ou sem decimal)
    if [[ ! "${delay}" =~ ^[0-9]+(\.[0-9]+)?$ ]]; then
        log_action "progress_bar: delay '${delay}' inválido - usando padrão 0.1." 'WARN'
        delay=0.1
    fi

    # Em modo silencioso ou sem TTY, não exibe o spinner - apenas aguarda
    if [[ "${SILENT}" == true || ! -t 1 ]]; then
        wait "${pid}"
        return $?
    fi

    # Loop de animação
    printf '  '
    while kill -0 "${pid}" 2>/dev/null; do
        local frame="${frames:${idx}:1}"
        printf "\r${CLR_CYAN} %s${CLR_RESET} " "${frame}"
        sleep "${delay}"
        idx=$(( (idx + 1) % frame_len ))
    done
    printf '\r   \r'   # Apaga o spinner

    wait "${pid}"
    return $?
}

# =============================================================================
# SEÇÃO 8 - UTILITÁRIOS DO SISTEMA DE ARQUIVOS
# =============================================================================

# @description Garante que um diretório exista, criando-o se necessário.
#              Em modo --dry-run apenas loga a ação sem criar.
#
# @arg $1  string  Caminho do diretório a garantir
#
# @exitcode 0  Diretório existe ou foi criado com sucesso
# @exitcode 1  Falha ao criar o diretório
#
# @example
#   ensure_directories "/caminho/para/diretorio"
ensure_directories() {
    local dir_path="${1:?ensure_directories: caminho obrigatório}"

    [[ -d "${dir_path}" ]] && return 0

    if [[ "${DRY_RUN}" == true ]]; then
        log_action "[DRY-RUN] Criaria diretório: ${dir_path}" 'INFO'
        return 0
    fi

    if mkdir -p "${dir_path}"; then
        log_action "Diretório criado: ${dir_path}" 'SUCCESS'
    else
        log_action "Falha ao criar o diretório: ${dir_path}" 'ERROR'
        return 1
    fi
}

# @description Verifica se um diretório possui permissão de escrita.
#              Em modo --dry-run pula a verificação.
#
# @arg $1  string  Caminho do diretório a verificar
#
# @exitcode 0  Permissão de escrita confirmada (ou dry-run)
# @exitcode 1  Sem permissão de escrita
#
# @example
#   check_write_permissions "/caminho/para/diretorio"
check_write_permissions() {
    local dir="${1:?check_write_permissions: caminho obrigatório}"

    if [[ "${DRY_RUN}" == true ]]; then
        log_action "[DRY-RUN] Verificaria permissões em: ${dir}" 'INFO'
        return 0
    fi

    if [[ ! -w "${dir}" ]]; then
        log_action "Sem permissão de escrita em: ${dir}" 'ERROR'
        return 1
    fi

    log_action "Permissão de escrita confirmada em: ${dir}" 'SUCCESS'
}

# =============================================================================
# SEÇÃO 9 - DETECÇÃO DE SISTEMA OPERACIONAL E PERMISSÕES
# =============================================================================

# @description Detecta o sistema operacional atual.
#
# @stdout  Uma das strings: linux | macos | windows | other
#
# @example
#   os="$(get_os)"
#   [[ "${os}" == 'linux' ]] && echo "Linux detectado"
get_os() {
    local os_name
    os_name="$(uname -s)"
    case "${os_name}" in
        Linux*)             printf 'linux'   ;;
        Darwin*)            printf 'macos'   ;;
        CYGWIN*|MINGW*|MSYS*) printf 'windows' ;;
        *)                  printf 'other'   ;;
    esac
}

# @description Verifica se o script está rodando como root (Linux/macOS/WSL).
#
# @exitcode 0  É root
# @exitcode 1  Não é root
is_root() {
    [[ "$(id -u)" -eq 0 ]]
}

# @description Verifica se o script está rodando com privilégios de administrador
#              no Git Bash / MinGW (Windows).
#
# @exitcode 0  É administrador
# @exitcode 1  Não é administrador ou `net` não disponível
is_admin() {
    command -v net &>/dev/null && net session &>/dev/null
}

# @description Retorna o prefixo do prompt personalizado baseado em permissões.
#              Indica visualmente se o usuário tem privilégios elevados.
#
# @stdout  String de prompt (ex: "[ROOT] user@host:~# " ou "user@host:~$ ")
_build_prompt_prefix() {
    local user host
    user="$(whoami)"
    host="$(hostname -s 2>/dev/null || hostname)"

    if is_root || is_admin 2>/dev/null; then
        printf "${CLR_MAGENTA}[ROOT]${CLR_RESET} ${CLR_BOLD}%s@%s${CLR_RESET}:~# " \
            "${user}" "${host}"
    else
        printf "${CLR_CYAN}%s@%s${CLR_RESET}:~\$ " "${user}" "${host}"
    fi
}

# =============================================================================
# SEÇÃO 10 - SINCRONIZAÇÃO DO REPOSITÓRIO
# =============================================================================

# @description Sincroniza o repositório de plugins com o remoto.
#              Se já existir localmente, faz pull; caso contrário, clona.
#              Respeita UPDATE_THRESHOLD para evitar updates excessivos,
#              salvo se FORCE_UPD=true ou flag -f/--force for passada.
#
# @arg $1  string  (opcional) '-y' ou '--force' para forçar atualização
#
# @exitcode 0  Repositório sincronizado com sucesso
# @exitcode 1  Falha na operação git
#
# @example
#   sync_repo          # Atualiza somente se necessário
#   sync_repo --force  # Força atualização independente do threshold
sync_repo() {
    local force_flag="${1:-}"
    local force_update="${FORCE_UPD}"

    [[ "${force_flag}" == '-y' || "${force_flag}" == '--force' ]] && force_update=true

    ensure_directories "${REPO_DIR}"
    check_write_permissions "${REPO_DIR}"

    if [[ "${DRY_RUN}" == true ]]; then
        log_action "[DRY-RUN] Sincronizaria repositório: ${REPO_URL} → ${REPO_DIR}" 'INFO'
        return 0
    fi

    if [[ -d "${REPO_DIR}/.git" ]]; then
        local last_update current_time age
        last_update="$(stat -c '%Y' "${REPO_DIR}" 2>/dev/null || stat -f '%m' "${REPO_DIR}")"
        current_time="$(date +%s)"
        age=$(( current_time - last_update ))

        if [[ ${age} -lt ${UPDATE_THRESHOLD} && "${force_update}" != true ]]; then
            log_action "Repositório atualizado há menos de 24h. Use -f/--force para forçar." 'INFO'
            return 0
        fi

        log_action "Atualizando repositório de plugins..." 'INFO'
        git -C "${REPO_DIR}" pull --quiet &
        progress_bar $!
        log_action "Repositório atualizado com sucesso." 'SUCCESS'
    else
        log_action "Clonando repositório de plugins pela primeira vez..." 'INFO'
        git clone --quiet "${REPO_URL}" "${REPO_DIR}" &
        progress_bar $!
        log_action "Repositório clonado com sucesso." 'SUCCESS'
    fi
}

# =============================================================================
# SEÇÃO 11 - RESOLUÇÃO DE VERSÃO
# =============================================================================

# @description Encontra o arquivo .zip com a versão mais alta em um diretório.
#              Usa ordenação de versão semântica (sort -V) case-insensitive.
#
# @arg $1  string  Caminho do diretório onde procurar arquivos .zip
#
# @stdout  Nome do arquivo .zip com a versão mais alta (ex: v2.1.0.zip)
# @exitcode 0  Versão encontrada
# @exitcode 1  Diretório inválido ou sem arquivos .zip
#
# @example
#   latest="$(find_latest_version "${REPO_DIR}/iris/killovsky/antilink")"
find_latest_version() {
    local dir="${1:?find_latest_version: diretório obrigatório}"

    if [[ ! -d "${dir}" ]]; then
        log_action "Diretório não encontrado: ${dir}" 'WARN'
        return 1
    fi

    # Usa mapfile para evitar word-splitting em nomes com espaços
    local versions=()
    mapfile -t versions < <(
        find "${dir}" -maxdepth 1 -type f -iname '*.zip' \
            -exec basename {} .zip \; 2>/dev/null | sort -fV
    )

    if [[ ${#versions[@]} -eq 0 ]]; then
        log_action "Nenhum arquivo .zip encontrado em: ${dir}" 'WARN'
        return 1
    fi

    # A última linha após sort -fV é a mais alta
    printf '%s.zip\n' "${versions[-1]}"
}

# =============================================================================
# SEÇÃO 12 - EXECUÇÃO SEGURA DE COMANDOS EXTERNOS
# =============================================================================

# @description Exibe um comando e solicita confirmação antes de executá-lo via eval.
#              Nunca executa automaticamente sem FORCE_YES=true ou -y passado.
#              Em modo --dry-run apenas exibe o comando sem executar.
#
# @arg $1  string  Comando a ser avaliado e possivelmente executado
#
# @exitcode 0  Usuário confirmou e comando executou com sucesso (ou dry-run)
# @exitcode 1  Falha na execução do comando
# @exitcode 2  Usuário recusou a execução
#
# @example
#   confirm_and_run_eval "sudo apt-get install -y libsomething"
confirm_and_run_eval() {
    local script="${1:?confirm_and_run_eval: comando obrigatório}"

    if [[ "${DRY_RUN}" == true ]]; then
        log_action "[DRY-RUN] Executaria: ${script}" 'WARN'
        return 0
    fi

    if [[ "${FORCE_YES}" == true ]]; then
        log_action "Auto-executando (--yes): ${script}" 'WARN'
        if eval "${script}"; then
            log_action "Comando executado com sucesso." 'SUCCESS'
            return 0
        else
            log_action "Falha ao executar: ${script}" 'ERROR'
            return 1
        fi
    fi

    # Prompt interativo
    while true; do
        printf '\n'
        printf "${CLR_WARN}[ATENÇÃO]${CLR_RESET} O seguinte comando será executado:\n\n"
        printf "  ${CLR_WHITE}%s${CLR_RESET}\n\n" "${script}"
        printf '[s/y] Executar  [n] Pular  [q] Cancelar tudo\n'
        read -rp "$(_build_prompt_prefix)" confirm

        case "${confirm,,}" in
            s|y)
                if eval "${script}"; then
                    log_action "Comando executado com sucesso." 'SUCCESS'
                    return 0
                else
                    log_action "Falha ao executar: ${script}" 'ERROR'
                    return 1
                fi
                ;;
            n)
                log_action "Execução do comando pulada pelo usuário." 'WARN'
                return 2
                ;;
            q|quit|exit)
                log_action "Operação cancelada pelo usuário." 'INFO'
                exit 0
                ;;
            *)
                printf "${CLR_WARN}Opção inválida.${CLR_RESET} Use s/y, n ou q.\n"
                ;;
        esac
    done
}

# @description Executa um comando de pré-instalação se for válido e não for "none".
#
# @arg $1  string  Comando de pré-instalação (ou "none" / string vazia para pular)
#
# @exitcode 0  Executado com sucesso ou pulado
# @exitcode 1  Falha na execução
#
# @example
#   run_pre_install "sudo apt-get install -y libssl-dev"
run_pre_install() {
    local pre_cmd="${1:-}"

    if [[ -z "${pre_cmd}" || "${pre_cmd}" == 'none' || "${pre_cmd}" == 'null' ]]; then
        log_action "Sem comando de pré-instalação definido." 'INFO'
        return 0
    fi

    log_action "Executando pré-instalação..." 'WARN'
    confirm_and_run_eval "${pre_cmd}"
}

# @description Executa um comando de pós-instalação se for válido e não for "none".
#
# @arg $1  string  Comando de pós-configuração (ou "none" / string vazia para pular)
# @arg $2  string  (opcional) Caminho de instalação para contexto
#
# @exitcode 0  Executado com sucesso ou pulado
# @exitcode 1  Falha na execução
#
# @example
#   run_post_install "npm install --prefix /caminho/install" "/caminho/install"
run_post_install() {
    local post_cmd="${1:-}"
    local install_path="${2:-}"

    if [[ -z "${post_cmd}" || "${post_cmd}" == 'none' || "${post_cmd}" == 'null' ]]; then
        log_action "Sem comando de pós-configuração definido." 'INFO'
        return 0
    fi

    log_action "Executando pós-configuração..." 'WARN'
    confirm_and_run_eval "${post_cmd}"
}

# =============================================================================
# SEÇÃO 13 - INSTALAÇÃO DE ARQUIVOS ZIP
# =============================================================================

# @description Descompacta um arquivo .zip em um diretório de destino.
#              Em modo --dry-run apenas loga a ação.
#
# @arg $1  string  Caminho completo do arquivo .zip
# @arg $2  string  Diretório de destino da extração
# @arg $3  string  (opcional) Diretório final pós-extração (para logging)
#
# @exitcode 0  Extração bem-sucedida (ou dry-run)
# @exitcode 1  Arquivo não encontrado ou falha na extração
#
# @example
#   install_zip "Plugins/iris/dev/cmd/v1.0.zip" "lib/Commands" "lib/Commands/cmd"
install_zip() {
    local zip_file="${1:?install_zip: arquivo .zip obrigatório}"
    local dest_dir="${2:?install_zip: diretório de destino obrigatório}"
    local final_dir="${3:-${dest_dir}}"

    if [[ ! -f "${zip_file}" ]]; then
        log_action "Arquivo não encontrado: ${zip_file}" 'ERROR'
        return 1
    fi

    ensure_directories "${dest_dir}"

    if [[ "${DRY_RUN}" == true ]]; then
        log_action "[DRY-RUN] Extrairia ${zip_file} → ${final_dir}" 'INFO'
        return 0
    fi

    log_action "Extraindo $(basename "${zip_file}") → ${final_dir}..." 'INFO'

    unzip -o "${zip_file}" -d "${dest_dir}" &>/dev/null &
    local unzip_pid=$!
    progress_bar "${unzip_pid}"

    if wait "${unzip_pid}"; then
        log_action "Extração concluída com sucesso: ${final_dir}" 'SUCCESS'
    else
        log_action "Falha ao extrair: ${zip_file}" 'ERROR'
        return 1
    fi
}

# =============================================================================
# SEÇÃO 14 - HANDLER DE REINSTALAÇÃO (diretório existente)
# =============================================================================

# @description Verifica se o diretório de instalação já existe e pergunta ao
#              usuário como proceder: sobrescrever, reinstalar ou cancelar.
#              FORCE_YES=true → sobrescreve automaticamente.
#
# @arg $1  string  Caminho do instruct.json do plugin
# @arg $2  string  Caminho do arquivo .zip a instalar
# @arg $3  string  Caminho do diretório final pós-instalação
#
# @exitcode 0  Pronto para instalar (usuário confirmou ou dir não existe)
# @exitcode 1  Arquivo JSON inválido ou operação cancelada
#
# @example
#   check_and_handle_installation "$json" "$zip" "$final_dir"
check_and_handle_installation() {
    local json_file="${1:?check_and_handle_installation: json obrigatório}"
    local zip_file="${2:?check_and_handle_installation: zip obrigatório}"
    local final_dir="${3:?check_and_handle_installation: final_dir obrigatório}"

    if [[ ! -f "${json_file}" ]]; then
        log_action "Arquivo de instruções não encontrado: ${json_file}" 'ERROR'
        return 1
    fi

    if [[ ! -f "${zip_file}" ]]; then
        log_action "Arquivo .zip não encontrado: ${zip_file}" 'ERROR'
        return 1
    fi

    # Detecta HotFix para destacar a opção de sobrescrita
    local hotfix_label=''
    [[ "${zip_file,,}" == *'hotfix'* ]] && \
        hotfix_label="${CLR_WARN} ← HOTFIX RECOMENDADO${CLR_RESET}"

    # Lê diretórios do JSON
    local installed_dir install_dir
    installed_dir="$(jq -r '.installed.value // empty' "${json_file}")"
    install_dir="$(jq -r '.location.value // empty' "${json_file}")"

    if [[ -z "${installed_dir}" || -z "${install_dir}" ]]; then
        log_action "instruct.json inválido: campos 'installed.value' ou 'location.value' ausentes." 'ERROR'
        return 1
    fi

    # Diretório de destino não existe → instalação limpa
    if [[ ! -d "${installed_dir}" ]]; then
        log_action "Instalação limpa em: ${installed_dir}" 'INFO'
        install_zip "${zip_file}" "${install_dir}" "${final_dir}"
        return $?
    fi

    # Diretório já existe → pergunta ao usuário
    log_action "Plugin já instalado em: ${installed_dir}" 'WARN'

    if [[ "${FORCE_YES}" == true ]]; then
        log_action "Auto-sobrescrita ativada (--yes)." 'INFO'
        install_zip "${zip_file}" "${install_dir}" "${final_dir}"
        return $?
    fi

    if [[ "${DRY_RUN}" == true ]]; then
        log_action "[DRY-RUN] Perguntaria ao usuário como proceder com ${installed_dir}." 'INFO'
        return 0
    fi

    printf '\n'
    printf "${CLR_WARN}O diretório já existe:${CLR_RESET} %s\n\n" "${installed_dir}"
    printf "  1) Sobrescrever (mantém configs existentes)%s\n" "${hotfix_label}"
    printf "  2) Apagar e reinstalar (Clean Install)\n"
    printf "  3) Cancelar\n\n"

    while true; do
        read -rp "$(_build_prompt_prefix)" choice
        case "${choice}" in
            1)
                log_action "Sobrescrevendo conteúdo em: ${installed_dir}" 'WARN'
                install_zip "${zip_file}" "${install_dir}" "${final_dir}"
                return $?
                ;;
            2)
                log_action "Removendo instalação anterior: ${installed_dir}" 'WARN'
                rm -rf "${installed_dir}"
                install_zip "${zip_file}" "${install_dir}" "${final_dir}"
                return $?
                ;;
            3)
                log_action "Instalação cancelada pelo usuário." 'INFO'
                return 1
                ;;
            *)
                printf "${CLR_WARN}Opção inválida.${CLR_RESET} Escolha 1, 2 ou 3.\n"
                ;;
        esac
    done
}

# =============================================================================
# SEÇÃO 15 - DOWNLOAD E INSTALAÇÃO DE PLUGIN
# =============================================================================

# @description Coordena o download e instalação completa de um plugin:
#              1) Resolve versão (latest ou específica)
#              2) Verifica reinstalação
#              3) Executa pré-install
#              4) Extrai .zip
#              5) Executa pós-install
#
# @arg $1  string  Nome do bot
# @arg $2  string  Nome do desenvolvedor
# @arg $3  string  Nome do comando/plugin
# @arg $4  string  Versão (ex: v1.0.zip | latest)
#
# @exitcode 0  Plugin instalado com sucesso
# @exitcode 1  Falha em qualquer etapa
#
# @example
#   download_function "iris" "killovsky" "antilink" "latest"
#   download_function "iris" "killovsky" "antilink" "v2.1.0.zip"
download_function() {
    local bot_name="${1:?download_function: bot_name obrigatório}"
    local dev_name="${2:?download_function: dev_name obrigatório}"
    local command_name="${3:?download_function: command_name obrigatório}"
    local version="${4:-latest}"

    local zip_dir="${REPO_DIR}/${bot_name}/${dev_name}/${command_name}"
    local json_file="${zip_dir}/instruct.json"

    if [[ ! -f "${json_file}" ]]; then
        log_action "instruct.json não encontrado: ${json_file}" 'ERROR'
        return 1
    fi

    # Lê metadados do JSON
    local install_path final_dir os_key pre_cmd post_cmd
    os_key="$(get_os)"
    install_path="$(jq -r '.location.value // empty' "${json_file}")"
    final_dir="$(jq -r '.installed.value // empty' "${json_file}")"
    pre_cmd="$(jq -r ".install.value.${os_key}.command // empty" "${json_file}" 2>/dev/null || true)"
    post_cmd="$(jq -r ".configuration.value.${os_key}.command // empty" "${json_file}" 2>/dev/null || true)"

    if [[ -z "${install_path}" || -z "${final_dir}" ]]; then
        log_action "instruct.json incompleto (location ou installed ausentes): ${json_file}" 'ERROR'
        return 1
    fi

    # Resolve versão "latest"
    if [[ "${version}" == 'latest' ]]; then
        version="$(find_latest_version "${zip_dir}")" || {
            log_action "Impossível determinar versão mais recente em: ${zip_dir}" 'ERROR'
            return 1
        }
    fi

    local zip_file="${zip_dir}/${version}"

    if [[ ! -f "${zip_file}" ]]; then
        log_action "Arquivo não encontrado: ${zip_file}" 'ERROR'
        return 1
    fi

    # Verifica reinstalação e instala
    check_and_handle_installation "${json_file}" "${zip_file}" "${final_dir}" || return 1

    # Pré-instalação (dependências do plugin)
    [[ -n "${pre_cmd}" ]] && run_pre_install "${pre_cmd}"

    # Pós-configuração (setup do plugin)
    [[ -n "${post_cmd}" ]] && run_post_install "${post_cmd}" "${install_path}"

    log_action "Plugin '${command_name}' (${version}) instalado com sucesso." 'SUCCESS'
}

# =============================================================================
# SEÇÃO 16 - REGISTRO DE PACOTES INSTALADOS
# =============================================================================

# @description Adiciona uma entrada no arquivo de pacotes instalados,
#              garantindo que não haja duplicatas (case-insensitive).
#
# @arg $1  string  Linha no formato bot@dev@comando
#
# @exitcode 0  Sempre (falha silenciosa em operações de arquivo)
_register_package() {
    local package_line="${1:-}"
    [[ -z "${package_line}" ]] && return 0

    if [[ "${DRY_RUN}" == true ]]; then
        log_action "[DRY-RUN] Registraria pacote: ${package_line}" 'INFO'
        return 0
    fi

    # Cria o arquivo se não existir
    [[ ! -f "${INSTALLED_FILE}" ]] && touch "${INSTALLED_FILE}"

    # Adiciona apenas se não estiver presente (case-insensitive)
    if ! grep -qiF "${package_line}" "${INSTALLED_FILE}" 2>/dev/null; then
        printf '%s\n' "${package_line}" >> "${INSTALLED_FILE}"
    fi
}

# @description Remove uma entrada do arquivo de pacotes instalados.
#
# @arg $1  string  Linha no formato bot@dev@comando
_unregister_package() {
    local package_line="${1:-}"
    [[ -z "${package_line}" || ! -f "${INSTALLED_FILE}" ]] && return 0

    if [[ "${DRY_RUN}" == true ]]; then
        log_action "[DRY-RUN] Removeria registro: ${package_line}" 'INFO'
        return 0
    fi

    # Remove a linha do arquivo (case-insensitive via grep -iv)
    local tmp
    tmp="$(mktemp)"
    grep -ivF "${package_line}" "${INSTALLED_FILE}" > "${tmp}" 2>/dev/null || true
    mv "${tmp}" "${INSTALLED_FILE}"
}

# =============================================================================
# SEÇÃO 17 - SELEÇÃO INTERATIVA (UI)
# =============================================================================

# @description Exibe uma lista paginada de opções e retorna a escolhida na
#              variável global REPLY.
#
# @arg $1    string    Mensagem do prompt
# @arg $2..  string[]  Lista de opções disponíveis
#
# @global REPLY  Recebe o valor da opção escolhida
#
# @stdout  Interface de seleção numerada com paginação
# @exitcode 0  Opção selecionada com sucesso
# @exitcode 1  Sem opções disponíveis ou cancelado
#
# @example
#   local opts=("opcao1" "opcao2" "opcao3")
#   select_option "Escolha:" "${opts[@]}"
#   chosen="${REPLY}"
select_option() {
    local prompt="${1:?select_option: prompt obrigatório}"
    shift
    local options=("$@")
    local total="${#options[@]}"
    local page_size=10
    local page=0
    local total_pages=$(( (total + page_size - 1) / page_size ))

    if (( total == 0 )); then
        log_action "Nenhuma opção disponível." 'WARN'
        return 1
    fi

    while true; do
        local start=$(( page * page_size ))
        local current=("${options[@]:${start}:${page_size}}")
        local current_size="${#current[@]}"

        printf '\n'
        printf "${CLR_BOLD}%s${CLR_RESET}\n" "${prompt}"
        printf "${CLR_DIM}Página %d/%d - Diretório: %s${CLR_RESET}\n\n" \
            "$(( page + 1 ))" "${total_pages}" "$(pwd)"

        for (( i = 0; i < current_size; i++ )); do
            printf "  ${CLR_CYAN}%2d)${CLR_RESET} %s\n" "$(( i + 1 ))" "${current[i]}"
        done

        printf '\n'
        (( total_pages > 1 )) && \
            printf "  ${CLR_DIM}d) Próxima página   a) Página anterior${CLR_RESET}\n"
        printf "  ${CLR_DIM}c) Cancelar${CLR_RESET}\n\n"

        read -rp "$(_build_prompt_prefix)" REPLY

        case "${REPLY,,}" in
            c|cancelar)
                log_action "Seleção cancelada pelo usuário." 'INFO'
                return 1
                ;;
            d|next)
                if (( page + 1 < total_pages )); then
                    (( page++ )); clear
                else
                    printf "${CLR_WARN}Você já está na última página.${CLR_RESET}\n"
                fi
                ;;
            a|prev)
                if (( page > 0 )); then
                    (( page-- )); clear
                else
                    printf "${CLR_WARN}Você já está na primeira página.${CLR_RESET}\n"
                fi
                ;;
            '')
                printf "${CLR_WARN}Entrada vazia. Tente novamente.${CLR_RESET}\n"
                ;;
            *)
                if [[ "${REPLY}" =~ ^[1-9][0-9]*$ ]] \
                    && (( REPLY >= 1 && REPLY <= current_size )); then
                    REPLY="${current[$(( REPLY - 1 ))]}"
                    printf '\n'
                    log_action "Selecionado: ${REPLY}" 'INFO'
                    return 0
                else
                    printf "${CLR_WARN}Opção inválida: '%s'. Escolha 1-%d.${CLR_RESET}\n" \
                        "${REPLY}" "${current_size}"
                fi
                ;;
        esac
    done
}

# =============================================================================
# SEÇÃO 18 - LISTAGEM DE BOTS, DEVS, COMANDOS E VERSÕES
# =============================================================================

# @description Lista bots disponíveis no repositório local e permite selecionar um.
#              O resultado fica em REPLY.
#
# @global REPLY  Nome do bot selecionado
# @exitcode 0  Bot selecionado
# @exitcode 1  Nenhum bot encontrado ou seleção cancelada
list_bots() {
    local bots=()
    mapfile -t bots < <(
        find "${REPO_DIR}" -mindepth 1 -maxdepth 1 -type d ! -name '.*' \
            -exec basename {} \; 2>/dev/null | sort -f
    )

    if [[ ${#bots[@]} -eq 0 ]]; then
        log_action "Nenhum bot encontrado. Execute: ./plugins.sh update" 'ERROR'
        return 1
    fi

    select_option "Escolha um bot:" "${bots[@]}"
}

# @description Lista desenvolvedores disponíveis para um bot e permite selecionar um.
#
# @arg $1  string  Nome do bot
# @global REPLY  Nome do desenvolvedor selecionado
# @exitcode 0  Desenvolvedor selecionado
# @exitcode 1  Nenhum dev encontrado ou cancelado
list_devs() {
    local bot_name="${1:?list_devs: bot_name obrigatório}"
    local devs=()
    mapfile -t devs < <(
        find "${REPO_DIR}/${bot_name}" -mindepth 1 -maxdepth 1 -type d \
            -exec basename {} \; 2>/dev/null | sort -f
    )

    if [[ ${#devs[@]} -eq 0 ]]; then
        log_action "Nenhum desenvolvedor encontrado para: ${bot_name}" 'WARN'
        return 1
    fi

    select_option "Escolha um desenvolvedor:" "${devs[@]}"
}

# @description Lista comandos disponíveis para um bot/dev e permite selecionar um.
#              Ordena por data de modificação (mais recente primeiro).
#
# @arg $1  string  Nome do bot
# @arg $2  string  Nome do desenvolvedor
# @global REPLY  Nome do comando selecionado
# @exitcode 0  Comando selecionado
# @exitcode 1  Nenhum comando encontrado ou cancelado
list_commands() {
    local bot_name="${1:?list_commands: bot_name obrigatório}"
    local dev_name="${2:?list_commands: dev_name obrigatório}"

    # Ordena por timestamp de modificação decrescente (mais novos primeiro)
    local commands=()
    mapfile -t commands < <(
        find "${REPO_DIR}/${bot_name}/${dev_name}" \
            -mindepth 1 -maxdepth 1 -type d -print0 2>/dev/null \
        | xargs -0 stat --printf='%Y\t%n\0' 2>/dev/null \
        | sort -rz -k1,1 \
        | while IFS=$'\t\0' read -r -d $'\0' _ts path; do
            basename "${path}"
          done
    )

    if [[ ${#commands[@]} -eq 0 ]]; then
        log_action "Nenhum comando encontrado para: ${bot_name}/${dev_name}" 'WARN'
        return 1
    fi

    select_option "Escolha um comando:" "${commands[@]}"
}

# @description Lista versões (.zip) disponíveis de um plugin e permite selecionar uma.
#              Exibe tamanho e data de modificação de cada versão.
#
# @arg $1  string  Nome do bot
# @arg $2  string  Nome do desenvolvedor
# @arg $3  string  Nome do comando
# @global REPLY  Nome do arquivo .zip selecionado (sem caminho)
# @exitcode 0  Versão selecionada
# @exitcode 1  Sem versões disponíveis ou cancelado
list_versions() {
    local bot_name="${1:?list_versions: bot_name obrigatório}"
    local dev_name="${2:?list_versions: dev_name obrigatório}"
    local command_name="${3:?list_versions: command_name obrigatório}"
    local zip_dir="${REPO_DIR}/${bot_name}/${dev_name}/${command_name}"

    local zip_files=()
    mapfile -t zip_files < <(
        find "${zip_dir}" -maxdepth 1 -type f -iname '*.zip' \
            -printf '%T@ %p\n' 2>/dev/null \
        | sort -rn | awk '{print $2}'
    )

    if [[ ${#zip_files[@]} -eq 0 ]]; then
        log_action "Nenhuma versão .zip disponível para: ${command_name}" 'WARN'
        return 1
    fi

    local formatted=()
    for f in "${zip_files[@]}"; do
        local fname size_kb mtime
        fname="$(basename "${f}")"
        size_kb=$(( $(stat -c '%s' "${f}" 2>/dev/null || echo 0) / 1024 ))
        mtime="$(stat -c '%y' "${f}" 2>/dev/null | cut -d'.' -f1)"
        formatted+=("${fname}  [${size_kb} KB | ${mtime}]")
    done

    select_option "Escolha uma versão:" "${formatted[@]}"

    # Extrai apenas o nome do arquivo (sem os metadados de exibição)
    REPLY="${REPLY%%  [*}"
}

# =============================================================================
# SEÇÃO 19 - EXIBIÇÃO DE README
# =============================================================================

# @description Exibe o README.md de um plugin com formatação colorida básica.
#              Suporta H1, H2, H3, listas (-) e blocos de código (```).
#
# @arg $1  string  Nome do bot
# @arg $2  string  Nome do desenvolvedor
# @arg $3  string  Nome do comando
#
# @stdout  Conteúdo do README.md formatado com ANSI
# @exitcode 0  README exibido com sucesso
# @exitcode 1  README.md não encontrado
#
# @example
#   show_readme "iris" "killovsky" "antilink"
show_readme() {
    local bot_name="${1:?}" dev_name="${2:?}" command_name="${3:?}"
    local readme="${REPO_DIR}/${bot_name}/${dev_name}/${command_name}/README.md"

    if [[ ! -f "${readme}" ]]; then
        log_action "README.md não encontrado para: ${command_name}" 'WARN'
        return 1
    fi

    clear
    printf '\n'
    awk -v r="${CLR_RESET}" -v h1="${CLR_INFO}" -v h2="${CLR_SUCCESS}" \
        -v h3="${CLR_WARN}" -v code="${CLR_WHITE}" -v dim="${CLR_DIM}" '
        BEGIN { in_code = 0 }
        /^# /   { printf "%s%s%s\n", h1,  substr($0,3), r; next }
        /^## /  { printf "%s%s%s\n", h2,  substr($0,4), r; next }
        /^### / { printf "%s%s%s\n", h3,  substr($0,5), r; next }
        /^```/  { in_code = !in_code; next }
        /^- /   { printf "  • %s\n", substr($0,3); next }
        { if (in_code) printf "%s  %s%s\n", code, $0, r
          else          printf "%s\n", $0 }
    ' "${readme}"
    printf '\n'
}

# =============================================================================
# SEÇÃO 20 - PESQUISA DE PLUGINS
# =============================================================================

# @description Pesquisa plugins disponíveis no repositório local filtrando pelo
#              termo fornecido (case-insensitive, busca em nome de bot/dev/comando).
#
# @arg $1  string  Termo de busca
#
# @stdout  Lista de plugins encontrados no formato bot/dev/comando
# @exitcode 0  Resultados encontrados
# @exitcode 1  Nenhum resultado ou repositório não clonado
#
# @example
#   search_plugins "antilink"
search_plugins() {
    local term="${1:?search_plugins: termo de busca obrigatório}"

    if [[ ! -d "${REPO_DIR}" ]]; then
        log_action "Repositório não encontrado. Execute: ./plugins.sh update" 'ERROR'
        return 1
    fi

    local results=()
    mapfile -t results < <(
        find "${REPO_DIR}" -mindepth 3 -maxdepth 3 -type d \
            -iname "*${term}*" 2>/dev/null \
        | sed "s|${REPO_DIR}/||"
    )

    if [[ ${#results[@]} -eq 0 ]]; then
        log_action "Nenhum plugin encontrado para: '${term}'" 'WARN'
        return 1
    fi

    printf '\n%s Plugins encontrados para "%s":%s\n\n' \
        "${CLR_SUCCESS}" "${term}" "${CLR_RESET}"

    for r in "${results[@]}"; do
        printf '  • %s\n' "${r}"
    done
    printf '\n'
}

# =============================================================================
# SEÇÃO 21 - INFORMAÇÕES DE PLUGIN
# =============================================================================

# @description Exibe informações detalhadas de um plugin a partir do instruct.json.
#              Formato do argumento: bot@dev@comando
#
# @arg $1  string  Pacote no formato bot@dev@comando
#
# @stdout  Bloco formatado com metadados do plugin
# @exitcode 0  Informações exibidas
# @exitcode 1  Plugin ou instruct.json não encontrado
#
# @example
#   show_plugin_info "iris@killovsky@antilink"
show_plugin_info() {
    local input="${1:?show_plugin_info: pacote obrigatório}"
    IFS='@' read -ra parts <<< "${input}"
    local bot_name="${parts[0],,}"
    local dev_name="${parts[1],,}"
    local command_name="${parts[2],,}"
    local json_file="${REPO_DIR}/${bot_name}/${dev_name}/${command_name}/instruct.json"

    if [[ ! -f "${json_file}" ]]; then
        log_action "Plugin não encontrado: ${bot_name}/${dev_name}/${command_name}" 'ERROR'
        return 1
    fi

    local version description author
    version="$(find_latest_version "${REPO_DIR}/${bot_name}/${dev_name}/${command_name}" 2>/dev/null || printf 'desconhecida')"
    description="$(jq -r '.description.value // "Sem descrição"' "${json_file}" 2>/dev/null)"
    author="$(jq -r '.author.value // "Desconhecido"' "${json_file}" 2>/dev/null)"

    printf '\n'
    printf "${CLR_BOLD}Plugin:${CLR_RESET}      %s/%s/%s\n" "${bot_name}" "${dev_name}" "${command_name}"
    printf "${CLR_BOLD}Versão:${CLR_RESET}      %s\n" "${version}"
    printf "${CLR_BOLD}Autor:${CLR_RESET}       %s\n" "${author}"
    printf "${CLR_BOLD}Descrição:${CLR_RESET}   %s\n" "${description}"

    local is_installed='Não'
    if [[ -f "${INSTALLED_FILE}" ]] && \
       grep -qiF "${bot_name}@${dev_name}@${command_name}" "${INSTALLED_FILE}" 2>/dev/null; then
        is_installed="${CLR_SUCCESS}Sim${CLR_RESET}"
    fi
    printf "${CLR_BOLD}Instalado:${CLR_RESET}   ${is_installed}\n\n"
}

# =============================================================================
# SEÇÃO 22 - LISTAGEM DE PACOTES INSTALADOS
# =============================================================================

# @description Lista todos os plugins registrados em INSTALLED_FILE.
#              Indica visualmente se o diretório instalado ainda existe.
#
# @stdout  Tabela formatada de plugins instalados
# @exitcode 0  Lista exibida
# @exitcode 1  Nenhum pacote instalado
#
# @example
#   list_installed
list_installed() {
    if [[ ! -f "${INSTALLED_FILE}" ]] || [[ ! -s "${INSTALLED_FILE}" ]]; then
        log_action "Nenhum pacote instalado. Execute: ./plugins.sh install" 'INFO'
        return 1
    fi

    printf '\n%s Pacotes instalados:%s\n\n' "${CLR_BOLD}" "${CLR_RESET}"

    local count=0
    while IFS= read -r line || [[ -n "${line}" ]]; do
        [[ -z "${line}" || "${line}" =~ ^[[:space:]]*$ ]] && continue

        local json_file="${REPO_DIR}/${line//\@//}/instruct.json"
        local installed_dir=''
        [[ -f "${json_file}" ]] && \
            installed_dir="$(jq -r '.installed.value // empty' "${json_file}" 2>/dev/null || true)"

        local status_icon
        if [[ -n "${installed_dir}" && -d "${installed_dir}" ]]; then
            status_icon="${CLR_SUCCESS}✔${CLR_RESET}"
        else
            status_icon="${CLR_WARN}?${CLR_RESET}"
        fi

        printf '  %s  %s\n' "${status_icon}" "${line}"
        (( count++ ))
    done < "${INSTALLED_FILE}"

    printf '\n%s %d pacote(s) registrado(s).%s\n\n' "${CLR_DIM}" "${count}" "${CLR_RESET}"
}

# =============================================================================
# SEÇÃO 23 - FUNÇÕES PRINCIPAIS DE GESTÃO DE PACOTES
# =============================================================================

# @description Instala um plugin a partir de parâmetros no formato bot@dev@cmd[@ver].
#              Se a versão for omitida ou "latest", instala a mais recente.
#
# @arg $1  string  Pacote no formato bot@dev@comando[@versão]
#
# @exitcode 0  Instalado com sucesso
# @exitcode 1  Parâmetros inválidos ou falha
#
# @example
#   install_via_params "iris@killovsky@antilink@latest"
#   install_via_params "iris@killovsky@antilink@v2.1.0"
install_via_params() {
    local input="${1:?install_via_params: pacote obrigatório}"
    IFS='@' read -ra args <<< "${input}"
    local bot_name="${args[0],,}"
    local dev_name="${args[1],,}"
    local command_name="${args[2],,}"
    local version="${args[3]:-latest}"
    version="${version,,}"

    if [[ -z "${bot_name}" || -z "${dev_name}" || -z "${command_name}" ]]; then
        log_action "Formato inválido. Use: bot@dev@comando[@versão]" 'ERROR'
        return 1
    fi

    local zip_version
    if [[ -z "${version}" || "${version}" == 'latest' ]]; then
        log_action "Instalando versão mais recente de: ${command_name}" 'INFO'
        zip_version='latest'
    else
        # Normaliza: adiciona 'v' se necessário e '.zip' se ausente
        [[ "${version}" != v* ]] && version="v${version}"
        [[ "${version}" != *.zip ]] && version="${version}.zip"
        zip_version="${version}"
        log_action "Instalando versão ${zip_version} de: ${command_name}" 'INFO'
    fi

    download_function "${bot_name}" "${dev_name}" "${command_name}" "${zip_version}" || return 1
    _register_package "${bot_name}@${dev_name}@${command_name}"
}

# @description Remove um plugin instalado. Lê o caminho real de instalação do
#              instruct.json para não apagar arquivos do repositório local.
#
# @arg $1  string  Pacote no formato bot@dev@comando
#
# @exitcode 0  Removido com sucesso
# @exitcode 1  Parâmetros inválidos, plugin não instalado ou falha
#
# @example
#   remove_function "iris@killovsky@antilink"
remove_function() {
    local input="${1:?remove_function: pacote obrigatório}"
    IFS='@' read -ra args <<< "${input}"
    local bot_name="${args[0],,}"
    local dev_name="${args[1],,}"
    local command_name="${args[2],,}"

    if [[ -z "${bot_name}" || -z "${dev_name}" || -z "${command_name}" ]]; then
        log_action "Formato inválido. Use: bot@dev@comando" 'ERROR'
        return 1
    fi

    local json_file="${REPO_DIR}/${bot_name}/${dev_name}/${command_name}/instruct.json"

    if [[ ! -f "${json_file}" ]]; then
        log_action "instruct.json não encontrado. Não é possível localizar a instalação." 'ERROR'
        return 1
    fi

    # BUG CORRIGIDO: v1 removia do REPO_DIR (arquivos do repositório!).
    # Agora lê o caminho real de instalação do instruct.json.
    local installed_dir
    installed_dir="$(jq -r '.installed.value // empty' "${json_file}")"

    if [[ -z "${installed_dir}" ]]; then
        log_action "Campo 'installed.value' ausente no instruct.json." 'ERROR'
        return 1
    fi

    if [[ ! -d "${installed_dir}" ]]; then
        log_action "Plugin '${command_name}' não está instalado em: ${installed_dir}" 'WARN'
        _unregister_package "${bot_name}@${dev_name}@${command_name}"
        return 0
    fi

    if [[ "${DRY_RUN}" == true ]]; then
        log_action "[DRY-RUN] Removeria: ${installed_dir}" 'WARN'
        return 0
    fi

    log_action "Removendo '${command_name}' de: ${installed_dir}" 'WARN'
    rm -rf "${installed_dir}"
    _unregister_package "${bot_name}@${dev_name}@${command_name}"
    log_action "Plugin '${command_name}' removido com sucesso." 'SUCCESS'
}

# @description Instalação interativa: guia o usuário pela seleção de bot,
#              desenvolvedor, comando, exibe o README e confirma antes de instalar.
#
# @exitcode 0  Plugin instalado com sucesso
# @exitcode 1  Cancelado ou falha
#
# @example
#   install_function
install_function() {
    local bot_name dev_name command_name version

    list_bots || return 1
    bot_name="${REPLY,,}"

    list_devs "${bot_name}" || return 1
    dev_name="${REPLY,,}"

    list_commands "${bot_name}" "${dev_name}" || return 1
    command_name="${REPLY,,}"

    show_readme "${bot_name}" "${dev_name}" "${command_name}" || true

    if [[ "${FORCE_YES}" != true ]]; then
        printf '\nDeseja instalar este plugin? '
        read -rp "[s/y = sim | n = não]: " confirm
        printf '\n'

        case "${confirm,,}" in
            s|y) ;;  # prossegue
            n)
                log_action "Instalação cancelada pelo usuário." 'WARN'
                return 1
                ;;
            *)
                log_action "Resposta inválida. Instalação cancelada." 'WARN'
                return 1
                ;;
        esac
    fi

    list_versions "${bot_name}" "${dev_name}" "${command_name}" || return 1
    version="${REPLY}"

    download_function "${bot_name}" "${dev_name}" "${command_name}" "${version}" || return 1
    _register_package "${bot_name}@${dev_name}@${command_name}"
    log_action "Instalação concluída: ${bot_name}@${dev_name}@${command_name}" 'SUCCESS'
}

# @description Atualiza todos os plugins instalados ou um específico.
#              Relê INSTALLED_FILE e reinstala cada entrada com a versão "latest".
#              Pula entradas duplicadas ou malformadas.
#
# @arg $1  string  (opcional) Pacote específico no formato bot@dev@comando
#
# @exitcode 0  Todos os pacotes atualizados com sucesso
# @exitcode 1  Nenhum pacote instalado ou erro
#
# @example
#   upgrade_function                          # Atualiza todos
#   upgrade_function "iris@killovsky@antilink" # Atualiza um
upgrade_function() {
    local target="${1:-}"

    # Upgrade de pacote específico via parâmetro
    if [[ -n "${target}" ]]; then
        install_via_params "${target}@latest"
        return $?
    fi

    if [[ ! -f "${INSTALLED_FILE}" || ! -s "${INSTALLED_FILE}" ]]; then
        log_action "Nenhum pacote instalado. Execute: ./plugins.sh install" 'ERROR'
        return 1
    fi

    declare -A processed=()
    local updated=0 failed=0

    while IFS= read -r package || [[ -n "${package}" ]]; do
        # Ignora linhas vazias ou só com espaços
        [[ -z "${package}" || "${package}" =~ ^[[:space:]]*$ ]] && continue

        # Ignora duplicatas (case-insensitive)
        if [[ -n "${processed[${package,,}]+x}" ]]; then
            log_action "Duplicata ignorada: ${package}" 'WARN'
            continue
        fi
        processed["${package,,}"]=1

        # Valida formato: exige exatamente 3 campos separados por @
        IFS='@' read -ra parts <<< "${package}"
        if [[ ${#parts[@]} -ne 3 ]]; then
            log_action "Formato inválido ignorado: '${package}'" 'WARN'
            continue
        fi

        log_action "Atualizando: ${package}..." 'INFO'

        if download_function "${parts[0],,}" "${parts[1],,}" "${parts[2],,}" 'latest'; then
            log_action "Atualizado com sucesso: ${package}" 'SUCCESS'
            (( updated++ ))
        else
            log_action "Falha ao atualizar: ${package}" 'ERROR'
            (( failed++ ))
        fi

    done < "${INSTALLED_FILE}"

    log_action "Atualização concluída: ${updated} atualizado(s), ${failed} com falha." \
        "$( (( failed > 0 )) && printf 'WARN' || printf 'SUCCESS')"
}

# =============================================================================
# SEÇÃO 24 - VERIFICAÇÃO DE DEPENDÊNCIAS
# =============================================================================

# @description Verifica se todas as dependências obrigatórias estão instaladas.
#              Exibe instruções de instalação para as que faltam.
#
# @exitcode 0  Todas as dependências satisfeitas
# @exitcode 1  Uma ou mais dependências ausentes
check_dependencies() {
    local missing=()
    local deps=('git' 'jq' 'unzip')

    for dep in "${deps[@]}"; do
        command -v "${dep}" &>/dev/null || missing+=("${dep}")
    done

    if [[ ${#missing[@]} -eq 0 ]]; then
        return 0
    fi

    log_action "Dependências ausentes: ${missing[*]}" 'ERROR'
    printf '\n%sInstale as dependências antes de continuar:%s\n\n' \
        "${CLR_BOLD}" "${CLR_RESET}"

    for dep in "${missing[@]}"; do
        case "${dep}" in
            jq)
                printf '  jq:    Linux  → sudo apt install jq\n'
                printf '         macOS  → brew install jq\n'
                printf '         Windows → https://jqlang.github.io/jq/download\n\n'
                ;;
            git)
                printf '  git:   Linux  → sudo apt install git\n'
                printf '         macOS  → brew install git\n'
                printf '         Windows → https://git-scm.com/downloads\n\n'
                ;;
            unzip)
                printf '  unzip: Linux  → sudo apt install unzip\n'
                printf '         macOS  → brew install unzip\n\n'
                ;;
        esac
    done

    return 1
}

# =============================================================================
# SEÇÃO 25 - PARSING DE FLAGS GLOBAIS
# =============================================================================

# @description Processa todas as flags globais dos argumentos passados ao script.
#              Remove as flags reconhecidas de "$@" e exporta variáveis globais.
#              Deve ser chamada antes de qualquer outra função.
#
# @arg $@  Todos os argumentos passados ao script
# @stdout  Mantém apenas argumentos não-flag para o comando principal
#
# @internal
_parse_global_flags() {
    local -a remaining=()

    for arg in "$@"; do
        case "${arg}" in
            -y|--yes)       FORCE_YES=true  ;;
            -f|--force)     FORCE_UPD=true  ;;
            -s|--silent)    SILENT=true     ;;
            --dry-run)      DRY_RUN=true    ;;
            --no-color)
                NO_COLOR=true
                _setup_colors   # Reaplicar sem cores
                ;;
            *)
                remaining+=("${arg}")
                ;;
        esac
    done

    # Substitui os args globais pelos args sem as flags
    set -- "${remaining[@]}"
    CLEAN_ARGS=("$@")
}

# Array global que contém os argumentos sem as flags após _parse_global_flags
CLEAN_ARGS=()

# =============================================================================
# SEÇÃO 26 - TEXTOS DE AJUDA
# =============================================================================

# @description Exibe a mensagem de ajuda resumida e sai.
# @internal
_show_help_short() {
    printf '%bplugins.sh%b v%s - Gerenciador de Plugins KillovSky\n\n' \
        "${CLR_BOLD}" "${CLR_RESET}" "${SCRIPT_VERSION}"
    printf 'Uso: %s <comando> [pacote] [flags]\n\n' "${SCRIPT_NAME}"
    printf 'Comandos:\n'
    printf '  update              Sincroniza o repositório de plugins\n'
    printf '  install [pkg]       Instala um plugin\n'
    printf '  upgrade [pkg]       Atualiza plugin(s) instalado(s)\n'
    printf '  remove  <pkg>       Remove um plugin\n'
    printf '  list                Lista plugins instalados\n'
    printf '  search  <termo>     Pesquisa plugins disponíveis\n'
    printf '  info    <pkg>       Exibe informações de um plugin\n'
    printf '\nFlags: -y --yes | -f --force | -s --silent | --dry-run | --no-color\n'
    printf '\nDocumentação completa: %s --help-full\n' "${SCRIPT_NAME}"
    printf 'Exemplos:\n'
    printf '  %s update\n' "${SCRIPT_NAME}"
    printf '  %s install iris@killovsky@antilink@latest\n' "${SCRIPT_NAME}"
    printf '  %s upgrade\n' "${SCRIPT_NAME}"
    printf '  %s remove iris@killovsky@antilink\n' "${SCRIPT_NAME}"
}

# @description Exibe a documentação completa (cabeçalho do script) e sai.
# @internal
_show_help_full() {
    grep '^#' "${BASH_SOURCE[0]}" | grep -v '^#!' | sed 's/^# \?//' | \
    awk '
        BEGIN { p=0 }
        /^=/ { p=1 }
        p { print }
    '
}

# =============================================================================
# SEÇÃO 27 - FUNÇÃO PRINCIPAL
# =============================================================================

# @description Ponto de entrada do script. Parseia flags, seleciona o comando
#              e delega para a função correspondente.
#
# @arg $@  Argumentos da linha de comando
#
# @exitcode 0  Comando executado com sucesso
# @exitcode 1  Comando inválido ou falha na execução
#
# @example
#   main update
#   main install iris@killovsky@antilink@latest --yes
#   main upgrade --dry-run
#   main remove iris@killovsky@antilink
#   main list
#   main search antilink
#   main info iris@killovsky@antilink
main() {
    # 1. Parseia flags globais e popula CLEAN_ARGS
    _parse_global_flags "$@"
    set -- "${CLEAN_ARGS[@]+"${CLEAN_ARGS[@]}"}"

    # 2. Adquire lock exclusivo (previne execuções paralelas)
    _acquire_lock
    trap '_release_lock' EXIT

    # 3. Garante que o diretório de trabalho é o do script
    cd "${SCRIPT_DIR}"

    # 4. Inicializa o log file
    [[ ! -f "${LOG_FILE}" ]] && touch "${LOG_FILE}"

    # 5. Banner (omitido em modo silencioso ou sem TTY)
    if [[ "${SILENT}" == false && -t 1 ]]; then
        clear
        printf '%b===================================================%b\n' \
            "${CLR_CYAN}" "${CLR_RESET}"
        printf '%b  plugins.sh v%s - Gerenciador de Plugins%b\n' \
            "${CLR_BOLD}" "${SCRIPT_VERSION}" "${CLR_RESET}"
        printf '%b===================================================%b\n\n' \
            "${CLR_CYAN}" "${CLR_RESET}"
    fi

    # 6. Aviso de modo dry-run
    [[ "${DRY_RUN}" == true ]] && \
        log_action "Modo DRY-RUN ativo - nenhuma alteração será feita." 'WARN'

    # 7. Checa dependências obrigatórias
    check_dependencies || exit 1

    # 8. Roteamento de comandos
    local cmd="${1:-}"

    case "${cmd,,}" in
        update)
            sync_repo "${2:-}"
            ;;
        install)
            if [[ "${2:-}" == *'@'* ]]; then
                install_via_params "${2}"
            else
                install_function
            fi
            ;;
        upgrade)
            if [[ "${2:-}" == *'@'* ]]; then
                upgrade_function "${2}"
            else
                upgrade_function
            fi
            ;;
        remove)
            if [[ -z "${2:-}" ]]; then
                log_action "Uso: ${SCRIPT_NAME} remove bot@dev@comando" 'ERROR'
                exit 1
            fi
            remove_function "${2}"
            ;;
        list)
            list_installed
            ;;
        search)
            if [[ -z "${2:-}" ]]; then
                log_action "Uso: ${SCRIPT_NAME} search <termo>" 'ERROR'
                exit 1
            fi
            search_plugins "${2}"
            ;;
        info)
            if [[ -z "${2:-}" ]]; then
                log_action "Uso: ${SCRIPT_NAME} info bot@dev@comando" 'ERROR'
                exit 1
            fi
            show_plugin_info "${2}"
            ;;
        --version|-v)
            printf '%s\n' "${SCRIPT_VERSION}"
            ;;
        -h|--help)
            _show_help_short
            exit 0
            ;;
        --help-full)
            _show_help_full
            exit 0
            ;;
        '')
            _show_help_short
            exit 1
            ;;
        *)
            log_action "Comando desconhecido: '${cmd}'. Use --help para ajuda." 'ERROR'
            _show_help_short
            exit 1
            ;;
    esac
}

# =============================================================================
# PONTO DE ENTRADA
# =============================================================================
main "$@"