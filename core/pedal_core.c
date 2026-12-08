/* pedal_core.c — núcleo DSP do simulador de pedaleira.
 *
 * Embrulha a engine do Frost (https://github.com/freelender/frost-gp5, MIT) numa API pequena e estável,
 * usada igualmente pelo AudioWorklet do navegador e pela ferramenta de linha de comando (tools/render.mjs).
 *
 * Regras herdadas do Frost, que também valem no pedal real:
 *   - mono, 44,1 kHz, float em [-1, 1] (a engine aceita até ±16 entre estágios);
 *   - sem alocação de memória: tudo é estático;
 *   - até 9 slots; por cadeia, no máximo 1 efeito da classe "delay", 2 de "modulação", 1 de "reverb" e 2 IRs
 *     (pc_type_workspace diz a classe de cada tipo; a interface respeita esses limites).
 *
 * Valores de parâmetro chegam como o "knob" da interface (inteiro, nas faixas de effects.json) e são convertidos
 * para o valor do DSP pela mesma tabela que a tela do pedal usa (frost_control_to_dsp).
 *
 * Copyright (c) 2026 David Falcão Neto. Licença MIT (ver LICENSE). Código do Frost: ver THIRD_PARTY_NOTICES.md.
 */
#include <math.h>
#include "engine/bundle.c"          /* a engine e os efeitos do Frost numa única unidade de compilação */
#include "engine/control_catalog.h"
#include "pedal_core.h"

#define PC_MAX_BLOCK 128u

static FrostChain chain;
static FrostDelay delay_workspace;
static FrostModulation modulation_pool[FROST_MOD_WORKSPACES];
static FrostReverb reverb_workspace;

static float in_buffer[PC_MAX_BLOCK];
static float out_buffer[PC_MAX_BLOCK];
static float ir_buffer[FROST_IR_MAX];

static void bind_workspaces(void)
{
    frost_chain_init(&chain);
    (void)frost_chain_bind_delay(&chain, &delay_workspace);
    (void)frost_chain_bind_modulation(&chain, modulation_pool);
    (void)frost_chain_bind_reverb(&chain, &reverb_workspace);
}

PC_API void pc_init(void) { bind_workspaces(); }

PC_API unsigned pc_version(void) { return PC_VERSION; }
PC_API unsigned pc_sample_rate(void) { return 44100u; }
PC_API unsigned pc_max_block(void) { return PC_MAX_BLOCK; }
PC_API unsigned pc_slot_count(void) { return FROST_SLOTS; }
PC_API unsigned pc_effect_count(void) { return FROST_EFFECTS; }
PC_API unsigned pc_ir_max_taps(void) { return FROST_IR_MAX; }

/* 0 nenhuma, 1 IR, 2 delay, 3 modulação, 4 reverb. */
PC_API unsigned pc_type_workspace(unsigned type) { return type < FROST_EFFECTS ? frost_type_workspace(type) : 0u; }

PC_API unsigned pc_workspace_capacity(unsigned klass)
{
    switch (klass) {
    case 1: return FROST_IR_WORKSPACES;
    case 2: return FROST_DELAY_WORKSPACES;
    case 3: return FROST_MOD_WORKSPACES;
    case 4: return FROST_REVERB_WORKSPACES;
    default: return 0u;
    }
}

/* Buffers de troca: o JavaScript escreve a entrada aqui e lê a saída daqui, sem alocar nada. */
PC_API float *pc_input(void) { return in_buffer; }
PC_API float *pc_output(void) { return out_buffer; }
PC_API float *pc_ir_buffer(void) { return ir_buffer; }

/* Monta uma cadeia nova. types[i] = tipo do slot i (FROST_EMPTY = 255 deixa vazio). Recomeça do zero:
 * todos os slots ficam nos valores padrão e desligados; a interface reenvia knobs e liga/desliga depois.
 * Devolve 1 se aceita, 0 se recusada (tipo inválido ou limite de classe excedido). */
PC_API int pc_set_chain(const unsigned *types, unsigned count)
{
    if (count > FROST_SLOTS) return 0;
    bind_workspaces();
    return frost_chain_configure(&chain, types, count);
}

PC_API unsigned *pc_types_buffer(void)
{
    static unsigned types[FROST_SLOTS];
    return types;
}

PC_API unsigned pc_slot_type(unsigned slot) { return slot < FROST_SLOTS ? chain.slots[slot].type : FROST_EMPTY; }

/* Gira um knob: valor inteiro na escala da interface (min..max de effects.json). */
PC_API int pc_set_knob(unsigned slot, unsigned param, int knob)
{
    unsigned type;
    if (slot >= FROST_SLOTS) return 0;
    type = chain.slots[slot].type;
    if (type >= FROST_EFFECTS) return 0;
    return frost_chain_set(&chain, slot, param, frost_control_to_dsp(type, param, knob));
}

PC_API int pc_enable(unsigned slot, unsigned on) { return frost_chain_enable(&chain, slot, on ? 1u : 0u); }

/* Carrega um IR de gabinete no slot (que deve ser do tipo IR). O JavaScript escreve os coeficientes em
 * pc_ir_buffer() primeiro; taps <= pc_ir_max_taps(). Silencia aquele slot por um instante. */
PC_API int pc_load_ir(unsigned slot, unsigned taps)
{
    if (taps == 0u || taps > FROST_IR_MAX) return 0;
    return frost_chain_load_ir(&chain, slot, ir_buffer, taps);
}

/* Processa count amostras de pc_input() para pc_output(). count <= pc_max_block().
 * Devolve 1 se tudo certo, 0 se um estágio produziu valor inválido (o bloco sai em silêncio e a engine se recupera). */
/* Guarda contra números subnormais. No pedal, o Cortex-M4F zera subnormais no hardware (modo flush-to-zero);
 * em WebAssembly não há esse modo, e quando reverbs, filtros e envelopes decaem perto de zero o x86 fica dezenas
 * de vezes mais lento (medido: 4,6 % -> 45 % do tempo real numa cauda de silêncio). Somar um ruído de -240 dBFS,
 * inaudível e abaixo de qualquer conversor, mantém os estados internos longe da faixa subnormal. */
#define PC_DENORMAL_GUARD 1e-12f
static uint32_t guard_seed = 22222u;

/* Proteção de saída: limitador suave. Transparente até -1 dBFS (0,891); acima disso o excesso é comprimido por uma
 * tangente hiperbólica e a saída nunca passa de 1,0. Evita o clipping digital áspero quando um preset fica alto
 * (por exemplo, um importado de outro aparelho, com modelos de ganho diferente). */
#define PC_LIMIT_KNEE 0.891f

static float soft_limit(float x)
{
    float a = x < 0.0f ? -x : x;
    if (a <= PC_LIMIT_KNEE) return x;
    a = PC_LIMIT_KNEE + (1.0f - PC_LIMIT_KNEE) * tanhf((a - PC_LIMIT_KNEE) / (1.0f - PC_LIMIT_KNEE));
    return x < 0.0f ? -a : a;
}

static unsigned limit_hits;

PC_API int pc_process(unsigned count)
{
    unsigned i;
    int ok;
    if (count > PC_MAX_BLOCK) count = PC_MAX_BLOCK;
    for (i = 0; i < count; ++i) {
        guard_seed = guard_seed * 1664525u + 1013904223u;
        in_buffer[i] += PC_DENORMAL_GUARD * ((float)(int32_t)guard_seed * (1.0f / 2147483648.0f));
    }
    ok = frost_chain_process_guarded(&chain, in_buffer, out_buffer, count, 0);
    for (i = 0; i < count; ++i) {
        float y = out_buffer[i];
        if (y > PC_LIMIT_KNEE || y < -PC_LIMIT_KNEE) {
            out_buffer[i] = soft_limit(y);
            ++limit_hits;
        }
    }
    return ok;
}

/* Quantas amostras passaram pelo limitador desde o último pedido (zera a contagem). */
PC_API unsigned pc_limit_hits(void)
{
    unsigned n = limit_hits;
    limit_hits = 0;
    return n;
}

PC_API unsigned pc_faults(void) { return chain.faults; }
