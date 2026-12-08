# Avisos de terceiros

O arquivo `pedal_core.wasm` contém, compilados, a engine e os efeitos do **Frost**. Os demais itens abaixo são
recursos usados pelo app ou referências de estudo.

## Frost — engine e efeitos (compilados em pedal_core.wasm)

- Origem: https://github.com/freelender/frost-gp5, commit `d584ca5c35d170af4bd4eb499b1bd21a2f38a7a8`
  (baixado por `tools/fetch-deps.sh`; o código-fonte não é copiado para este repositório).
- Arquivos usados: `engine/` e `effects/` (via `engine/bundle.c`), e `tools/export_effects.c` para gerar o catálogo.
- Os modelos do Frost são *inspirados* em equipamentos conhecidos; não são emulações exatas nem endossadas pelos
  fabricantes. Os nomes na tela são os do próprio Frost.
- O Frost declara que partes dele seguem interfaces e exemplos do OpenGP5 (MIT) e que seus kernels de pesquisa
  com NAM ficam fora do código distribuído. Detalhes em `vendor/frost-gp5/THIRD_PARTY_NOTICES.md`.

```
MIT License

Copyright (c) 2026 Frost contributors
Copyright (c) 2026 the OpenGP5 contributors
Copyright (c) 2026 Aleksandar Vukasinovic
Copyright (c) 2026 Thomas Hammer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## IR de gabinete embutido — "Cookie Monster"

- `app/public/irs/cookie-monster.wav` = `01-cookie-monster.wav` do **Jesters Brutal Pack 1.0**, de Jesters,
  dedicado ao domínio público sob **CC0 1.0**. Obtido do release v0.1.1 do Frost
  (SHA-256 `48b4e8dc8bde8595f8b8153128e99debd981c30b2b7a427e8bf8f3db0a84f49f`, conferido por `tools/fetch-deps.sh`).
- CC0 não exige atribuição; o crédito é dado como agradecimento.

## Referências de estudo (nenhum código copiado)

- OpenGP5 — https://github.com/OpenGP5/OpenGP5 (MIT): plataforma da Fase 3; clonado em `vendor/OpenGP5`.
- Valeton-GP180-Rev-Eng — GPL-3.0: só leitura, nada copiado.
- valeton-gp50 (MIT): documentação do formato `.prst` (cabeçalho, registros de modelo, bypass, ordem e parâmetros).
  O leitor (`app/src/prst/prst.ts`) e a tabela de equivalências (`app/src/prst/convert.ts`) foram escritos para este
  projeto e contêm só IDs numéricos, sem nomes nem catálogo da Valeton.

Nomes de modelos da Valeton não são distribuídos: o usuário pode carregar um arquivo próprio, que fica só no
navegador dele.

Este projeto não contém firmware, algoritmos, IRs, imagens nem marcas da Valeton.
