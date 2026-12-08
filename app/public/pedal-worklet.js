// pedal-worklet.js — AudioWorkletProcessor que roda o núcleo DSP (pedal_core.wasm) no fio de áudio.
// Recebe os bytes do .wasm e o catálogo em processorOptions; recebe comandos pela port:
//   { type: 'preset', preset, irs: { [slot]: Float32Array (44,1 kHz) } }   recria a cadeia inteira
//   { type: 'knob', slot, param, value }                                   gira um knob
//   { type: 'enable', slot, on }                                           liga/desliga um slot
//   { type: 'ir', slot, samples: Float32Array }                            troca o IR de um slot
//   { type: 'bypass', on }                                                 bypass geral (sinal seco)
// Envia: { type: 'ready', info }, { type: 'applied', ok, errors }, { type: 'meter', inPeak, outPeak, faults }, { type: 'error', message }
// Copyright (c) 2026 David Falcão Neto. Licença MIT.
import { instantiateCore, applyPreset, prepareIr } from './core-glue.js';

const METER_EVERY = 1764; // ~40 ms a 44,1 kHz

class PedalProcessor extends AudioWorkletProcessor {
    constructor(options) {
        super();
        const { wasmBytes, catalog } = options.processorOptions;
        this.catalog = catalog;
        this.core = null;
        this.pending = [];
        this.bypass = false;
        this.mono = new Float32Array(128);
        this.out = new Float32Array(128);
        this.inPeak = 0;
        this.outPeak = 0;
        this.meterCount = 0;
        this.port.onmessage = (e) => (this.core ? this.handle(e.data) : this.pending.push(e.data));
        instantiateCore(wasmBytes).then(
            (core) => {
                this.core = core;
                const workspace = Array.from({ length: core.effectCount }, (_, t) => core.typeWorkspace(t));
                const capacity = [0, 1, 2, 3, 4].map((k) => core.workspaceCapacity(k));
                this.port.postMessage({
                    type: 'ready',
                    info: { version: core.version, sampleRate: core.sampleRate, slotCount: core.slotCount, irMaxTaps: core.irMaxTaps, workspace, capacity },
                });
                for (const m of this.pending.splice(0)) this.handle(m);
            },
            (err) => this.port.postMessage({ type: 'error', message: String(err) }),
        );
    }

    handle(m) {
        const core = this.core;
        switch (m.type) {
            case 'preset': {
                const irs = {};
                for (const [slot, samples] of Object.entries(m.irs ?? {})) irs[slot] = prepareIr(samples, core.irMaxTaps);
                const r = applyPreset(core, m.preset, this.catalog, irs);
                this.port.postMessage({ type: 'applied', ok: r.ok, errors: r.errors });
                break;
            }
            case 'knob': core.setKnob(m.slot, m.param, m.value); break;
            case 'enable': core.enable(m.slot, m.on); break;
            case 'ir': core.loadIr(m.slot, prepareIr(m.samples, core.irMaxTaps)); break;
            case 'bypass': this.bypass = !!m.on; break;
        }
    }

    process(inputs, outputs) {
        const input = inputs[0];
        const output = outputs[0];
        const n = output[0]?.length ?? 128;
        if (this.mono.length < n) { this.mono = new Float32Array(n); this.out = new Float32Array(n); }
        const mono = this.mono.subarray(0, n);
        const out = this.out.subarray(0, n);

        // Entrada mono: o primeiro canal (guitarra na entrada 1 da interface). Sem entrada: silêncio.
        if (input && input.length > 0) mono.set(input[0].subarray(0, n));
        else mono.fill(0);

        if (this.core && !this.bypass) this.core.process(mono, out);
        else out.set(mono);

        for (let i = 0; i < n; i++) {
            const a = Math.abs(mono[i]), b = Math.abs(out[i]);
            if (a > this.inPeak) this.inPeak = a;
            if (b > this.outPeak) this.outPeak = b;
        }
        for (const ch of output) ch.set(out);

        this.meterCount += n;
        if (this.meterCount >= METER_EVERY) {
            this.port.postMessage({
                type: 'meter',
                inPeak: this.inPeak,
                outPeak: this.outPeak,
                faults: this.core ? this.core.faults() : 0,
                limiting: this.core ? this.core.limitHits() > 0 : false,
            });
            this.inPeak = this.outPeak = 0;
            this.meterCount = 0;
        }
        return true;
    }
}

registerProcessor('pedal-processor', PedalProcessor);
