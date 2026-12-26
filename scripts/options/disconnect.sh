#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT_DIR}"
printf "[ÍRIS] → Removendo sessão WhatsApp...\n"
rm -rf sessions/ baileys_auth_info/ 2>/dev/null || true
printf "[OK]   → Sessão removida. Próximo start pedirá novo QR Code.\n"
