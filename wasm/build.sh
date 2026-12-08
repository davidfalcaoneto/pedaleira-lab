#!/usr/bin/env bash
# Compila o núcleo DSP para WebAssembly e gera o catálogo de efeitos.
#   Saídas: app/public/pedal_core.wasm   (usado pelo AudioWorklet e por tools/render.mjs)
#           app/src/catalog/effects.json (nomes, faixas e rótulos dos parâmetros)
# Requer o Emscripten. Se o emcc não estiver no PATH, usa EMSDK (padrão: ~/emsdk).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FROST="$ROOT/vendor/frost-gp5"
OUT_WASM="$ROOT/app/public/pedal_core.wasm"
OUT_CATALOG="$ROOT/app/src/catalog/effects.json"
TMP="$ROOT/build"

if ! command -v emcc >/dev/null 2>&1; then
    EMSDK="${EMSDK:-$HOME/emsdk}"
    # shellcheck disable=SC1091
    EMSDK_QUIET=1 source "$EMSDK/emsdk_env.sh"
fi
[ -f "$FROST/engine/bundle.c" ] || { echo "Frost não encontrado. Rode tools/fetch-deps.sh primeiro." >&2; exit 1; }

mkdir -p "$TMP" "$(dirname "$OUT_WASM")" "$(dirname "$OUT_CATALOG")"

# Mesmas opções de ponto flutuante que o Frost usa (-ffp-contract=off) para o som bater com o do pedal.
CFLAGS=(-std=gnu99 -O3 -msimd128 -ffp-contract=off -Wall -Wextra -Wno-unused-function -Wno-unused-parameter -I"$FROST" -I"$ROOT/core")

echo "== núcleo DSP -> pedal_core.wasm"
emcc "${CFLAGS[@]}" "$ROOT/core/pedal_core.c" -o "$OUT_WASM" \
    --no-entry -sSTANDALONE_WASM=1 -sALLOW_MEMORY_GROWTH=0 -sINITIAL_MEMORY=8MB -sSTACK_SIZE=256KB \
    -sERROR_ON_UNDEFINED_SYMBOLS=1 -sFILESYSTEM=0
ls -l "$OUT_WASM"

echo "== catálogo de efeitos -> effects.json"
emcc -std=gnu99 -O1 -I"$FROST" "$ROOT/tools/gen_catalog.c" -o "$TMP/gen_catalog.js" -sNODERAWFS=1 -sEXIT_RUNTIME=1
( cd "$ROOT" && node "$TMP/gen_catalog.js" "app/src/catalog/effects.json" )
echo "ok: $OUT_CATALOG"
