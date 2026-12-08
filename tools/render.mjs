#!/usr/bin/env node
// render.mjs — o "simulador offline": passa um WAV (ou um tom de teste) pela cadeia de um preset e grava o resultado.
// Usa exatamente o mesmo pedal_core.wasm e o mesmo core-glue.js do navegador.
//
//   node tools/render.mjs                                   # tom de teste, preset 01-crunch, saída build/render.wav
//   node tools/render.mjs --in guitarra.wav --out saida.wav --preset app/src/presets/defaults/01-crunch.json
//   node tools/render.mjs --list                            # lista os efeitos do catálogo
//
// Entrada: WAV PCM 16/24/32 bits ou float 32, mono ou estéreo (vira mono), qualquer taxa (reamostrada para 44,1 kHz).
// Saída: WAV mono PCM 16 bits, 44,1 kHz. Imprime picos, RMS e o custo de CPU (tempo real / tempo de processamento).
//
// Copyright (c) 2026 David Falcão Neto. Licença MIT.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { instantiateCore, applyPreset, prepareIr, SAMPLE_RATE } = await import(
    new URL('../app/public/core-glue.js', import.meta.url)
);

const { values: opt } = parseArgs({
    options: {
        in: { type: 'string' },
        out: { type: 'string', default: join(ROOT, 'build', 'render.wav') },
        preset: { type: 'string', default: join(ROOT, 'app', 'src', 'presets', 'defaults', '01-crunch.json') },
        seconds: { type: 'string' },
        tail: { type: 'string', default: '2' },
        list: { type: 'boolean', default: false },
    },
});

const catalog = JSON.parse(readFileSync(join(ROOT, 'app', 'src', 'catalog', 'effects.json'), 'utf8'));

if (opt.list) {
    for (const [id, fx] of Object.entries(catalog.effects)) {
        const params = fx.params.map((p) => `${p.name}[${p.min}..${p.max}]=${p.initial}`).join(', ');
        console.log(`${id.padStart(3)} ${fx.short.padEnd(7)} ${catalog.categories[fx.category].padEnd(14)} ${params}`);
    }
    process.exit(0);
}

// ---------- WAV ----------
function readWav(path) {
    const b = readFileSync(path);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error(`${path}: não é WAV`);
    let fmt = null, data = null;
    for (let p = 12; p + 8 <= b.length;) {
        const id = b.toString('ascii', p, p + 4), size = dv.getUint32(p + 4, true);
        if (id === 'fmt ') {
            let format = dv.getUint16(p + 8, true);
            if (format === 0xfffe) format = dv.getUint16(p + 32, true); // WAVE_FORMAT_EXTENSIBLE: subformato
            fmt = { format, channels: dv.getUint16(p + 10, true), rate: dv.getUint32(p + 12, true), bits: dv.getUint16(p + 22, true) };
        } else if (id === 'data') data = { offset: p + 8, size: Math.min(size, b.length - p - 8) };
        p += 8 + size + (size & 1);
    }
    if (!fmt || !data) throw new Error(`${path}: WAV sem fmt/data`);
    const bytes = fmt.bits / 8, frames = Math.floor(data.size / (bytes * fmt.channels));
    const mono = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
        let acc = 0;
        for (let c = 0; c < fmt.channels; c++) {
            const o = data.offset + (i * fmt.channels + c) * bytes;
            let v;
            if (fmt.format === 3 && fmt.bits === 32) v = dv.getFloat32(o, true);
            else if (fmt.format === 1 && fmt.bits === 16) v = dv.getInt16(o, true) / 32768;
            else if (fmt.format === 1 && fmt.bits === 24) v = ((dv.getInt8(o + 2) << 16) | (b[o + 1] << 8) | b[o]) / 8388608;
            else if (fmt.format === 1 && fmt.bits === 32) v = dv.getInt32(o, true) / 2147483648;
            else throw new Error(`${path}: formato WAV não suportado (formato ${fmt.format}, ${fmt.bits} bits)`);
            acc += v;
        }
        mono[i] = acc / fmt.channels;
    }
    return { samples: mono, rate: fmt.rate };
}

function resample(x, from, to) {
    if (from === to) return x;
    const n = Math.floor((x.length * to) / from), y = new Float32Array(n), r = from / to;
    for (let i = 0; i < n; i++) {
        const t = i * r, k = Math.floor(t), f = t - k;
        y[i] = (x[k] ?? 0) * (1 - f) + (x[k + 1] ?? 0) * f;
    }
    return y;
}

function writeWav16(path, x, rate) {
    const b = Buffer.alloc(44 + x.length * 2);
    b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVE', 8, 'ascii');
    b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
    b.write('data', 36, 'ascii'); b.writeUInt32LE(x.length * 2, 40);
    for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32768))), 44 + i * 2);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, b);
}

// Tom de teste: acorde de Mi (E2 B2 E3) dedilhado, cordas por Karplus-Strong, 4 s. Determinístico.
function testTone(seconds = 4) {
    const n = Math.round(seconds * SAMPLE_RATE), y = new Float32Array(n);
    let seed = 12345;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296) * 2 - 1;
    [[82.41, 0], [123.47, 0.04], [164.81, 0.08], [82.41, 2.0], [123.47, 2.03], [164.81, 2.06]].forEach(([f, t0]) => {
        const period = Math.round(SAMPLE_RATE / f), line = Float32Array.from({ length: period }, rnd);
        for (let i = Math.round(t0 * SAMPLE_RATE), k = 0; i < n; i++, k++) {
            const j = k % period, next = line[(j + 1) % period];
            y[i] += line[j] * 0.25;
            line[j] = 0.4985 * (line[j] + next);
        }
    });
    return y;
}

// ---------- execução ----------
const preset = JSON.parse(readFileSync(opt.preset, 'utf8'));
const core = await instantiateCore(readFileSync(join(ROOT, 'app', 'public', 'pedal_core.wasm')));

const irs = {};
(preset.slots ?? []).forEach((s, i) => {
    if (!s.ir) return;
    const w = readWav(join(ROOT, 'app', 'public', 'irs', s.ir));
    irs[i] = prepareIr(resample(w.samples, w.rate, SAMPLE_RATE), core.irMaxTaps);
});
const applied = applyPreset(core, preset, catalog, irs);
if (!applied.ok) { console.error('Preset com problemas:\n  ' + applied.errors.join('\n  ')); process.exit(1); }

let dry;
if (opt.in) { const w = readWav(opt.in); dry = resample(w.samples, w.rate, SAMPLE_RATE); }
else dry = testTone();
if (opt.seconds) dry = dry.subarray(0, Math.round(Number(opt.seconds) * SAMPLE_RATE));
const input = new Float32Array(dry.length + Math.round(Number(opt.tail) * SAMPLE_RATE));
input.set(dry);
const output = new Float32Array(input.length);

const t0 = process.hrtime.bigint();
// Em blocos de 128, como o AudioWorklet entrega.
for (let p = 0; p < input.length; p += 128) {
    core.process(input.subarray(p, Math.min(p + 128, input.length)), output.subarray(p, Math.min(p + 128, input.length)));
}
const ms = Number(process.hrtime.bigint() - t0) / 1e6;

const stats = (x) => {
    let peak = 0, sq = 0;
    for (const v of x) { peak = Math.max(peak, Math.abs(v)); sq += v * v; }
    const db = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf');
    return `pico ${db(peak)} dBFS, RMS ${db(Math.sqrt(sq / Math.max(1, x.length)))} dBFS`;
};
writeWav16(opt.out, output, SAMPLE_RATE);

const audioMs = (input.length / SAMPLE_RATE) * 1000;
console.log(`preset:  ${preset.name} — ` + preset.slots.map((s) => catalog.effects[s.type].short + (s.on === false ? '(off)' : '')).join(' > '));
console.log(`entrada: ${opt.in ?? 'tom de teste'} — ${stats(dry)}`);
console.log(`saída:   ${opt.out} — ${stats(output)}`);
console.log(`CPU:     ${ms.toFixed(0)} ms para ${(audioMs / 1000).toFixed(1)} s de áudio (${((ms / audioMs) * 100).toFixed(1)} % do tempo real)`);
console.log(`falhas da engine: ${core.faults()}`);
