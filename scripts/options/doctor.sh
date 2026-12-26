#!/usr/bin/env bash
# =============================================================================
# doctor.sh - Diagnóstico de saúde do registro de comandos
#
# Roda o mesmo processo de validação usado no boot (ModuleRegistry.seed())
# e mostra o resultado: comandos ativos, aliases e qualquer entrada
# em quarentena. Útil depois de renomear/remover comandos, ou sempre que
# `!ajuda` sugerir um comando que "não existe" para investigar a causa.
# =============================================================================
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT_DIR}"

printf "[ÍRIS] → Rodando diagnóstico do registro de comandos...\n\n"
node --import tsx/esm scripts/diagnostics/registry-doctor.ts
