#!/usr/bin/env bash
# =============================================================================
# custom.sh - Executa comandos personalizados digitados pelo usuário, em loop
# =============================================================================
set -uo pipefail
IFS=$'\n\t'

while true; do
  read -rp "[ÍRIS] → Digite um comando (ou 'sair' para encerrar): " cmd

  case "$cmd" in
    sair|exit|cancel|quit|q)
      printf "[ÍRIS] → Até logo!\n"
      exit 0
      ;;
    "")
      printf "[ÍRIS] → Nenhum comando fornecido, tente novamente.\n"
      ;;
    *)
      bash -c "$cmd"
      rc=$?
      if [[ $rc -ne 0 ]]; then
        printf "[WARN] → Comando saiu com código %s.\n" "$rc"
      fi
      # Continua o loop - o usuário pode rodar quantos comandos quiser
      # até digitar 'sair'. (Antes, o script encerrava após o primeiro
      # comando, apesar do próprio prompt dizer "ou 'sair' para encerrar",
      # o que implicava um loop contínuo que nunca existia de fato.)
      ;;
  esac
done
