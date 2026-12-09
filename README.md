# Pedaleira Lab

Simulador de pedaleira no navegador: cadeia de até 9 efeitos editável com um clique, volume, 4 footswitches e
áudio ao vivo da sua interface. O som vem da engine do [Frost](https://github.com/freelender/frost-gp5) (MIT),
um firmware aberto para a GP-5 sobre o OpenGP5, compilada para WebAssembly. São 68 tipos de efeito, entre eles
8 cabeçotes de amp e IR de gabinete.

O núcleo respeita os limites do pedal real (mono, 44,1 kHz, blocos de 64 amostras, memória fixa, no máximo
1 delay, 2 modulações, 1 reverb e 2 IRs por cadeia), para que a Fase 3 (rodar na GP-5) seja só um adaptador.

## Estrutura

```
core/          pedal_core.c/.h: API pequena sobre a engine do Frost (sem malloc, sem E/S)
wasm/build.sh  compila core/ -> app/public/pedal_core.wasm e gera app/src/catalog/effects.json
app/           React + TypeScript + Vite
  public/      pedal_core.wasm, core-glue.js (carrega o wasm), pedal-worklet.js (AudioWorklet), irs/
  src/audio/   engine.ts: AudioContext a 44,1 kHz, entrada ao vivo/loop/arquivo, volume, medidores
  src/ui/      Knob, FootswitchRow, ChainView, EffectPicker, ParamPanel, MidiPanel, ImportPanel
  src/presets/ formato JSON, presets de fábrica em defaults/, presets do usuário no navegador
  src/prst/    prst.ts (leitor de .prst), convert.ts (tabela própria .prst -> app), names.ts (nomes similares)
  src/midi/    BLE MIDI (Web Bluetooth), Web MIDI, aprender
tools/         fetch-deps.sh (Frost fixo + IR CC0), render.mjs (WAV entra, WAV sai), prst.mjs, gen_catalog.c
vendor/        clones de referência (OpenGP5, Frost); não versionado
```

## Preparar (uma vez)

Precisa de Git Bash, Node 20+ e Emscripten. Nada exige WSL nem administrador.

```bash
# Emscripten na pasta do usuário (~1 GB, fora do OneDrive)
git clone https://github.com/emscripten-core/emsdk.git ~/emsdk
~/emsdk/emsdk install latest && ~/emsdk/emsdk activate latest

bash tools/fetch-deps.sh          # Frost no commit fixo + IR "Cookie Monster" (SHA-256 conferido)
bash wasm/build.sh                # -> app/public/pedal_core.wasm e app/src/catalog/effects.json
cd app && npm install
```

Na rede da empresa, se o `npm` acusar `SELF_SIGNED_CERT_IN_CHAIN`, rode com os certificados do Windows:
`NODE_OPTIONS=--use-system-ca npm install`. A verificação TLS continua ligada.

## Usar

```bash
cd app && npm run dev             # abre em http://localhost:5173
```

1. **▶ Ligar áudio**. O padrão é o *Loop de teste*: dá para ouvir sem guitarra.
2. **Entrada ao vivo**: escolha a interface de áudio. O navegador pede permissão de microfone. Eco, supressão de
   ruído e ganho automático ficam desligados.
3. **Footswitches A–D**: em PRESET carregam os 4 presets do banco; em STOMP ligam e desligam os blocos.
4. **Teclado**: 1–4 footswitches, PgUp/PgDn banco, M modo, ← → seleciona o bloco, Espaço liga/desliga o bloco,
   B bypass geral.
5. **No editor**: clique num bloco da cadeia para editar, duplo clique liga e desliga, ◀ ▶ movem, **Edit** troca o
   efeito (o seletor abre na categoria do efeito atual, já marcado), **Clear** tira o bloco, **+** inclui. Efeitos
   que estourariam a memória do pedal aparecem desabilitados no seletor. Os **botões de módulo** abaixo dos knobs
   (um por bloco, com LED na cor do bloco) ligam e desligam cada bloco.
6. **Racks no topo**:
   - **Afinador**: lê a entrada antes dos efeitos (use a *Entrada ao vivo*). Mostra nota, Hz e cents; verde quando
     está a ±3 cents. Referência do Lá de 430 a 450 Hz. **MUTE** silencia a saída enquanto o afinador está ligado.
   - **Metrônomo**: 30–260 BPM, TAP, compasso de 1/4 a 7/4 (primeira batida acentuada) e volume próprio. Toca
     direto na saída, sem passar pelos efeitos nem pelo mute do afinador.
7. **Latência**: o selo **LAT** na tela mostra a estimativa de ida e volta (entrada + processamento + saída) e atualiza
   a cada segundo. Verde até 10 ms, amarelo até 20 ms, vermelho piscando acima disso. Passe o mouse para ver cada
   etapa. Com `+`, o navegador não informou a latência da entrada e o valor real é maior.

## O que fica guardado no navegador

Presets do usuário, lugar de cada preset nos bancos, MIDI, nomes similares, tema, afinador e metrônomo ficam no
`localStorage`. Os IRs
carregados (WAV) ficam no IndexedDB, já convertidos para mono a 44,1 kHz. Tudo vale só para este navegador e este
endereço: o site publicado e o `localhost` têm dados separados, e limpar os dados de navegação apaga tudo. Para levar
um preset a outro lugar, use **Exportar**.

## Controlador de pé por Bluetooth (Chocolate Plus)

1. Ligue a Chocolate Plus com o Bluetooth ativo. **Não** a pareie nas configurações do Windows: o app conecta direto,
   via Web Bluetooth.
2. No app: **MIDI BT** → **Conectar via Bluetooth…** e escolha o aparelho na lista do navegador. Só aparecem aparelhos
   BLE MIDI.
3. **Modo de preset** da Chocolate: cada footswitch manda um Program Change (PC 0 = preset 01), e os bancos andam de
   4 em 4, como os footswitches A–D da tela.
4. **Modos de CC**: em MIDI → Ações, clique **Aprender** e pise no botão. O app detecta se o botão é momentâneo
   (127 e depois 0) ou alternado. O pedal de expressão pode controlar o volume ou o pedal do WAH.
5. Se a conexão cair, o app reconecta sozinho. Depois de recarregar a página, clique em Conectar de novo; o
   navegador exige um clique.

Precisa de Chrome ou Edge. O USB (Web MIDI) continua disponível como alternativa, no mesmo painel.

Footswitches na tela:

- **PRESET**: os 4 presets do banco. Por padrão a ordem é a da lista (fábrica, depois os seus). Para mudar, carregue
  o preset e use **BANK** no topo da tela: escolher o banco só mostra aquele banco; o preset muda de lugar ao clicar
  na letra A–D. Se a posição estiver ocupada, o app pergunta antes, e os dois presets trocam de lugar. Importar ou
  apagar presets não move os outros: importados entram depois da última posição ocupada e o lugar do apagado fica
  vazio. ↺ volta à ordem padrão. O mapa fica salvo no navegador.
- **Salvar como…** abre uma janela com nome, banco e A–D, mostrando o que ocupa cada posição. Posição com preset seu:
  ele é substituído. Com preset de fábrica: o de fábrica vai para o fim da lista. **Salvar** grava sempre no mesmo
  lugar, inclusive num preset de fábrica (ex.: o Crunch continua em 1A, com a sua versão; **Restaurar fábrica**
  volta ao original).
- **STOMP**: por padrão, os 4 primeiros blocos que não são amp nem gabinete. Para escolher, selecione o bloco e use
  **STOMP — A B C D** na página dele. Vários blocos podem dividir um footswitch (liga/desliga juntos). A escolha fica
  no preset (salve); **Auto** volta à escolha automática. A letra aparece no canto do bloco.

Program Change endereça a posição: PC 0 = 1A, PC 1 = 1B, PC 4 = 2A (mais o deslocamento do painel MIDI).

Teclado: 1–4 footswitches, PgUp/PgDn banco, M modo.

Latência: o navegador soma a do sistema (veja o selo **LAT**). **⚡ Latência mínima** pede ao navegador o menor
buffer possível (reinicia o áudio e diz se o navegador aceitou). Se a placa estiver em 48 kHz, aparece um selo
amarelo: ajuste o formato para 44.100 Hz no Windows (Som → dispositivo → Formato), na entrada e na saída. No Windows, prefira o Chrome ou o Edge, uma interface
com driver próprio e fone com fio.
Se incomodar, o plano B é portar a interface para JUCE com ASIO e manter o mesmo `core/`.

## Importar presets .prst da GP-5 e da GP-50

**Importar .prst…** na barra (ou arraste os arquivos para a janela). Aceita vários arquivos ou uma pasta inteira; eles
entram nos presets do usuário, na ordem numérica dos nomes, depois dos 4 presets de fábrica. Se quiser que o PC 0 da
Chocolate carregue o primeiro importado, use MIDI → **PC 0 = preset 05**.

A conversão usa uma tabela própria de equivalências: cada modelo da pedaleira vira o efeito mais parecido do app, com
os parâmetros convertidos de escala. **O som é aproximado, não igual.** O relatório lista o que foi adaptado (tempo
de delay acima do limite, pitch virando oitavador, amp/drive de baixo, IR do usuário a recarregar, blocos de captura
que não existem no app). O app tem limite de 1 delay, 2 modulações, 1 reverb e 2 IRs; se o preset passar disso, saem
primeiro os blocos desligados.

### Nomes similares

O app não traz nomes de modelos da Valeton. Se você tiver um arquivo de nomes no formato
`{ "id": { "name": "..." } }` ou `{ "0x...": "nome" }` (por exemplo o `fxid_ring_gp5.json` do projeto valeton-gp50),
carregue-o em **Importar .prst… → Nomes dos modelos similares**. Os nomes ficam só no `localStorage` deste
navegador e aparecem como "Nome ≈ MODELO_DO_APP"; o que toca é sempre o modelo do app. "Esquecer nomes" apaga.

### Pela linha de comando

```bash
node tools/prst.mjs pasta/com/prst --render --quiet   # converte tudo, mede pico e limitador por preset
node tools/prst.mjs pasta/com/prst --json saida/       # grava cada preset convertido em JSON (formato do app)
```

## Testar o som sem navegador

```bash
node tools/render.mjs                                         # tom de teste, preset Crunch -> build/render.wav
node tools/render.mjs --in guitarra.wav --out saida.wav --preset app/src/presets/defaults/03-high-gain.json
node tools/render.mjs --list                                  # todos os efeitos e parâmetros
```

Imprime picos, RMS e o custo de CPU. Usa o mesmo `.wasm` do navegador.

## Formato de preset

```json
{ "name": "Crunch",
  "slots": [ { "type": 49, "on": true, "knobs": [55, 50, 55, 50, 50, 50, 38] },
             { "type": 3,  "on": true, "knobs": [80, 80, 9000], "ir": "cookie-monster.wav" } ] }
```

`type` é o ID estável do Frost (`render.mjs --list`). `knobs` estão na escala da tela (faixas em effects.json);
os que faltarem usam o valor padrão.

## Licença

MIT (ver `LICENSE`). Terceiros: `THIRD_PARTY_NOTICES.md`. Sem firmware, algoritmos, IRs ou marcas da Valeton.
