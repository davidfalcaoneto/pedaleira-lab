/* Gera app/src/catalog/effects.json a partir do catálogo de controles do Frost (os mesmos nomes, faixas,
 * passos e rótulos que a tela do pedal usa). Compilado com emcc e executado pelo Node em wasm/build.sh.
 * Copyright (c) 2026 David Falcão Neto. Licença MIT. */
#include <stdio.h>
#include "tools/export_effects.c"

int main(int argc, char **argv)
{
    if (argc != 2) { fprintf(stderr, "uso: gen_catalog <saida.json>\n"); return 2; }
    if (!export_effects(argv[1])) { fprintf(stderr, "não consegui escrever %s\n", argv[1]); return 1; }
    return 0;
}
