#!/usr/bin/env bash

# =============================================================
# Script de Busca em Documentação YAML - Ultra rápido
# =============================================================

set -o errexit
set -o nounset
set -o pipefail
IFS=$'\n\t'

# -----------------------------
# Funções auxiliares
# -----------------------------

show_help() {
    cat <<EOF
Uso: ${0##*/} [OPÇÕES] TERMO_BUSCA [TEMPLATE_SAIDA] [PREFIXO]

Argumentos:
  TERMO_BUSCA    Termo para busca na documentação (case-insensitive)
                 (use 'array' para obter comandos em formato de array)
  TEMPLATE_SAIDA Template para formatação de saída (opcional)
  PREFIXO        Prefixo para comandos na saída (opcional)

Opções:
  --help         Exibe esta ajuda
  --refresh      Limpa o caching antes de executar a busca

Exemplos:
  ${0##*/} bank
  ${0##*/} array
  ${0##*/} Games "Bem vindo!" "/"
  ${0##*/} --refresh Games
EOF
}

clear_cache() {
    local cache_dir="./lib/Scripts/Others/Cache"
    [[ -d "$cache_dir" ]] && find "$cache_dir" -name "*.txt" -exec rm -f {} \;
}

is_cache_valid() {
    local cache_file="$1"
    local cache_age=300  # 5 minutos
    [[ -f "$cache_file" ]] || return 1
    local file_age
    file_age=$(($(date +%s) - $(stat -c %Y "$cache_file")))
    (( file_age < cache_age ))
}

# Processa todos os arquivos YAML, filtra por padrão e gera saída formatada
# @param {string} pattern - Padrão de busca (vazio = tudo)
# @param {string} prefix - Prefixo dos comandos
perform_search_and_process() {
    local pattern="$1"
    local prefix="$2"
    local awk_pattern="${pattern:-.*}"

    find ./src/modules/commands/* -mindepth 1 -maxdepth 1 -type d \( -name 'Main' -o -name 'Default' \) -prune -o \
        -type f -name "details.yaml" -print0 |
    sort -z |
    xargs -0 -r awk -v pattern="$awk_pattern" -v prefix="$prefix" '
    BEGIN { hide = 0; found = 0; name = ""; types = ""; subcmds = ""; collecting_type = 0; collecting_subcmd = 0; }

    FNR == 1 {
        if (NR > 1) process_file()
        hide = 0; found = 0; name = ""; types = ""; subcmds = ""; collecting_type = 0; collecting_subcmd = 0;
    }

    function process_file() {
        if (hide || !found) return
        printf "📌 *%s*\n", toupper(name)
        printf "🔹 *Tipo:* %s\n", types
        printf "🔸 *Subcomandos:* "
        n = split(subcmds, arr, ", ")
        for (i=1; i<=n; i++) {
            if (i>1) printf ", "
            printf "`%s%s`", prefix, arr[i]
        }
        printf "\n\n"
    }

    {
        if (tolower($0) ~ tolower(pattern)) found = 1

        if (/^[[:space:]]*name:[[:space:]]*([^[:space:]]+)/) {
            name = $2
        }
        else if (/^[[:space:]]*type:/) { collecting_type = 1; collecting_subcmd = 0; next }
        else if (/^[[:space:]]*subcommands:/) { collecting_subcmd = 1; collecting_type = 0; next }
        else if (/^[[:space:]]*hide:[[:space:]]+true/) { hide = 1 }
        else if (/^[^[:space:]]/) { collecting_type = 0; collecting_subcmd = 0 }

        if (collecting_type && /^[[:space:]]*- /) {
            val = $0; sub(/^[[:space:]]*- /, "", val); gsub(/^[[:space:]]+|[[:space:]]+$/, "", val)
            types = types ? types ", " val : val
            if (tolower(val) ~ pattern) found = 1
        }
        if (collecting_subcmd && /^[[:space:]]*- /) {
            val = $0; sub(/^[[:space:]]*- /, "", val); gsub(/^[[:space:]]+|[[:space:]]+$/, "", val)
            subcmds = subcmds ? subcmds ", " val : val
            if (tolower(val) ~ pattern) found = 1
        }
    }

    END { process_file() }'
}

# Gera um array JSON com todos os comandos (subcomandos) de todos os arquivos NÃO ocultos
# @param {string} prefix - Prefixo dos comandos
generate_commands_array() {
    local prefix="$1"
    find ./src/modules/commands/* -mindepth 1 -maxdepth 1 -type d \( -name 'Main' -o -name 'Default' \) -prune -o \
        -type f -name "details.yaml" -print0 |
    sort -z |
    xargs -0 -r awk -v prefix="$prefix" '
    BEGIN { cmds = ""; collecting = 0; hide = 0; }
    FNR == 1 {
        if (NR > 1 && !hide) process_file()
        collecting = 0; hide = 0;
    }
    function process_file() {
        # Nada a fazer por enquanto, apenas coleta comandos durante a leitura
    }
    {
        if (/^[[:space:]]*hide:[[:space:]]+true/) { hide = 1 }
        if (/^[[:space:]]*subcommands:/) { collecting = 1; next }
        if (/^[[:space:]]*[^[:space:]]/ && !/^[[:space:]]*- /) { collecting = 0 }
        if (collecting && !hide && /^[[:space:]]*- /) {
            val = $0; sub(/^[[:space:]]*- /, "", val); gsub(/^[[:space:]]+|[[:space:]]+$/, "", val)
            cmds = cmds ? cmds ", " : ""
            cmds = cmds "\"" prefix val "\""
        }
    }
    END {
        if (!hide) process_file()  # processa o último arquivo se não oculto
        printf "[%s]\n", cmds
    }'
}

# -----------------------------
# Tratamento de argumentos
# -----------------------------
search="${1:-}"
menu_template="${2:-}"
prefix="${3:-}"

if [[ "${1:-}" == "--help" ]]; then
    show_help
    exit 0
fi

if [[ "${1:-}" == "--refresh" ]]; then
    clear_cache
    shift
    search="${1:-}"
    menu_template="${2:-}"
    prefix="${3:-}"
fi

# -----------------------------
# Cache
# -----------------------------
cache_dir="./lib/Scripts/Others/Cache"
mkdir -p "$cache_dir"
cache_specific_file="$cache_dir/_${search}.txt"
cache_general_file="$cache_dir/_.txt"
cache_array_file="$cache_dir/array.txt"

# Caso especial: array (formato JSON)
if [[ "$search" == "array" ]]; then
    if is_cache_valid "$cache_array_file"; then
        cat "$cache_array_file"
    else
        cmds_array_json=$(generate_commands_array "$prefix")
        echo "$cmds_array_json" > "$cache_array_file"
        echo "$cmds_array_json"
    fi
    exit 0
fi

# Busca normal com cache
if is_cache_valid "$cache_specific_file"; then
    result=$(cat "$cache_specific_file")
else
    result=$(perform_search_and_process "$search" "$prefix")
    if [[ -n "$result" ]]; then
        echo "$result" > "$cache_specific_file"
    else
        # Sem resultados: usa cache geral
        if is_cache_valid "$cache_general_file"; then
            result=$(cat "$cache_general_file")
        else
            result=$(perform_search_and_process "" "$prefix")  # busca tudo
            echo "$result" > "$cache_general_file"
        fi
        search="General"
    fi
fi

# Saída final com template
menu_output="${menu_template//#search/$search}"
echo -e "$menu_output\n\n🌟 Prefix: *$prefix*\n📚 E.g: \`${prefix}Menu --help\`\n\n$result"