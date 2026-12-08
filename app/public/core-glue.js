// core-glue.js — carrega pedal_core.wasm e expõe uma API em JavaScript.
// Usado igualmente pelo AudioWorklet (pedal-worklet.js) e pelo Node (tools/render.mjs): sem dependências,
// sem DOM, sem fetch (quem chama entrega os bytes do .wasm).
// Copyright (c) 2026 David Falcão Neto. Licença MIT.

export const EMPTY_TYPE = 255;
export const SAMPLE_RATE = 44100;
export const PEDAL_BLOCK = 64;

/** Instancia o núcleo a partir dos bytes do .wasm. Devolve um objeto com a API pronta. */
export async function instantiateCore(wasmBytes) {
    const module = await WebAssembly.compile(wasmBytes);
    // O .wasm autônomo pode pedir funções do sistema (WASI) que o núcleo nunca chama de fato; ficam como stubs.
    const imports = {};
    for (const imp of WebAssembly.Module.imports(module)) {
        if (imp.kind !== 'function') continue;
        (imports[imp.module] ??= {})[imp.name] = () => 0;
    }
    const instance = await WebAssembly.instantiate(module, imports);
    return wrapCore(instance.exports);
}

function wrapCore(x) {
    if (typeof x._initialize === 'function') x._initialize();
    x.pc_init();

    const memory = x.memory;
    const maxBlock = x.pc_max_block();
    const slotCount = x.pc_slot_count();
    const irMaxTaps = x.pc_ir_max_taps();
    // As visões precisam ser refeitas se a memória crescer; com ALLOW_MEMORY_GROWTH=0 ela nunca cresce.
    const input = new Float32Array(memory.buffer, x.pc_input(), maxBlock);
    const output = new Float32Array(memory.buffer, x.pc_output(), maxBlock);
    const irBuffer = new Float32Array(memory.buffer, x.pc_ir_buffer(), irMaxTaps);
    const typesBuffer = new Uint32Array(memory.buffer, x.pc_types_buffer(), slotCount);

    return {
        version: x.pc_version(),
        sampleRate: x.pc_sample_rate(),
        maxBlock,
        slotCount,
        irMaxTaps,
        effectCount: x.pc_effect_count(),

        /** Classe de memória do tipo: 0 nenhuma, 1 IR, 2 delay, 3 modulação, 4 reverb. */
        typeWorkspace: (type) => x.pc_type_workspace(type),
        workspaceCapacity: (klass) => x.pc_workspace_capacity(klass),

        /** Monta a cadeia (lista de tipos, até slotCount). Todos os slots começam desligados e no padrão. */
        setChain(types) {
            if (types.length > slotCount) return false;
            typesBuffer.fill(EMPTY_TYPE);
            types.forEach((t, i) => { typesBuffer[i] = t; });
            return x.pc_set_chain(typesBuffer.byteOffset, types.length) === 1;
        },
        slotType: (slot) => x.pc_slot_type(slot),
        setKnob: (slot, param, knob) => x.pc_set_knob(slot, param, Math.round(knob)) === 1,
        enable: (slot, on) => x.pc_enable(slot, on ? 1 : 0) === 1,

        /** Carrega coeficientes de IR (Float32Array ou array, até irMaxTaps) no slot. */
        loadIr(slot, coefficients) {
            const taps = Math.min(coefficients.length, irMaxTaps);
            if (taps === 0) return false;
            irBuffer.set(coefficients.subarray ? coefficients.subarray(0, taps) : coefficients.slice(0, taps));
            return x.pc_load_ir(slot, taps) === 1;
        },

        /** Processa src (Float32Array, qualquer tamanho) em dst, em blocos de 64 amostras como no pedal
         *  (o AudioWorklet entrega 128: viram 2 blocos). Devolve false se houve falha. */
        process(src, dst) {
            let ok = true;
            for (let pos = 0; pos < src.length; pos += PEDAL_BLOCK) {
                const n = Math.min(PEDAL_BLOCK, src.length - pos);
                for (let i = 0; i < n; i++) input[i] = src[pos + i];   // sem subarray: nada de lixo no fio de áudio
                if (x.pc_process(n) !== 1) ok = false;
                for (let i = 0; i < n; i++) dst[pos + i] = output[i];
            }
            return ok;
        },
        faults: () => x.pc_faults(),
        /** Amostras que passaram pelo limitador de saída desde a última chamada (zera a contagem). */
        limitHits: () => x.pc_limit_hits(),
    };
}

/** Aplica um preset inteiro ao núcleo.
 *  preset = { slots: [{ type, on, knobs: [..] }, ...] }  (knobs ausentes usam o valor inicial do catálogo)
 *  catalog = effects.json; irs = { [slot]: Float32Array já preparada por prepareIr }.
 *  Devolve { ok, errors: [] }. */
export function applyPreset(core, preset, catalog, irs = {}) {
    const errors = [];
    const slots = preset.slots ?? [];
    if (!core.setChain(slots.map((s) => s.type))) {
        return { ok: false, errors: ['cadeia recusada (tipo inválido ou limite de delay/modulação/reverb/IR)'] };
    }
    slots.forEach((slot, i) => {
        if (slot.type === EMPTY_TYPE) return;
        const fx = catalog.effects[String(slot.type)];
        if (!fx) { errors.push(`slot ${i + 1}: tipo ${slot.type} desconhecido`); return; }
        fx.params.forEach((p, k) => {
            const v = slot.knobs?.[k] ?? p.initial;
            if (!core.setKnob(i, k, v)) errors.push(`slot ${i + 1} ${fx.short} ${p.name}=${v} recusado`);
        });
        if (irs[i]) core.loadIr(i, irs[i]);
        core.enable(i, slot.on !== false);
    });
    return { ok: errors.length === 0, errors };
}

/** Prepara um IR para o núcleo: corta em maxTaps com fade nos últimos 10 %, e calibra o ganho como o Frost
 *  (tools/ir_normalize.py): pico da resposta em frequência em 1 (ganho unitário), soma absoluta <= 7,999
 *  (limite da engine). Recebe amostras mono já em 44,1 kHz. */
export function prepareIr(samples, maxTaps = 512) {
    const n = Math.min(samples.length, maxTaps);
    const out = new Float32Array(n);
    const fadeStart = Math.floor(n * 0.9);
    let l1 = 0;
    for (let i = 0; i < n; i++) {
        const fade = i < fadeStart ? 1 : (n - i) / (n - fadeStart);
        out[i] = samples[i] * fade;
        l1 += Math.abs(out[i]);
    }
    // Pico de |H(f)| em 513 frequências (DFT de 1024 pontos com zero-padding; feito só ao carregar o IR).
    let peak = 0;
    for (let k = 0; k <= 512; k++) {
        const w = (-2 * Math.PI * k) / 1024;
        let re = 0, im = 0;
        for (let i = 0; i < n; i++) { re += out[i] * Math.cos(w * i); im += out[i] * Math.sin(w * i); }
        peak = Math.max(peak, Math.hypot(re, im));
    }
    if (!(peak > 0) || !Number.isFinite(peak)) return out;
    const gain = Math.min(1 / peak, 7.999 / l1);
    for (let i = 0; i < n; i++) out[i] *= gain;
    return out;
}
