#!/usr/bin/env bash
# Baixa as dependências externas em versões fixas. Pode rodar de novo: o que já existe é conferido e mantido.
#   - Frost (engine e efeitos, MIT) em vendor/frost-gp5, no commit FROST_COMMIT;
#   - IR de gabinete "Cookie Monster" (Jesters Brutal Pack, CC0 1.0) em app/public/irs/, conferido por SHA-256.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FROST_URL="https://github.com/freelender/frost-gp5.git"
FROST_COMMIT="d584ca5c35d170af4bd4eb499b1bd21a2f38a7a8"
IR_URL="https://github.com/freelender/frost-gp5/releases/download/v0.1.1/01-cookie-monster.wav"
IR_SHA256="48b4e8dc8bde8595f8b8153128e99debd981c30b2b7a427e8bf8f3db0a84f49f"

FROST_DIR="$ROOT/vendor/frost-gp5"
if [ ! -d "$FROST_DIR/.git" ]; then
    mkdir -p "$ROOT/vendor"
    git clone --filter=blob:none "$FROST_URL" "$FROST_DIR"
fi
if [ "$(git -C "$FROST_DIR" rev-parse HEAD)" != "$FROST_COMMIT" ]; then
    git -C "$FROST_DIR" fetch --depth 1 origin "$FROST_COMMIT"
    git -C "$FROST_DIR" checkout --detach "$FROST_COMMIT"
fi
echo "frost-gp5: $(git -C "$FROST_DIR" rev-parse --short HEAD)"

IR_FILE="$ROOT/app/public/irs/cookie-monster.wav"
mkdir -p "$(dirname "$IR_FILE")"
if [ ! -f "$IR_FILE" ]; then
    # No Windows (schannel) em rede corporativa a checagem de revogação pode falhar: tenta de novo sem ela.
    # O certificado continua validado, e o SHA-256 abaixo confere o arquivo de qualquer forma.
    curl -fsSL -o "$IR_FILE.tmp" "$IR_URL" || curl -fsSL --ssl-no-revoke -o "$IR_FILE.tmp" "$IR_URL"
    mv "$IR_FILE.tmp" "$IR_FILE"
fi
GOT="$(sha256sum "$IR_FILE" | cut -d' ' -f1)"
if [ "$GOT" != "$IR_SHA256" ]; then
    echo "ERRO: SHA-256 do IR não confere ($GOT). Apague $IR_FILE e rode de novo." >&2
    exit 1
fi
echo "IR cookie-monster.wav: SHA-256 conferido"
