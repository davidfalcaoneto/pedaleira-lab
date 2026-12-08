#!/usr/bin/env node
// prst.mjs — converte arquivos .prst da GP-5/GP-50 com o mesmo código do app (app/src/prst) e, opcionalmente,
// toca cada preset convertido no núcleo (o mesmo pedal_core.wasm do navegador) para conferir volume e falhas.
//
//   node tools/prst.mjs <arquivo.prst | pasta> [...]            relatório da conversão
//   node tools/prst.mjs <pasta> --render                        + toca o tom de teste em cada preset
//   node tools/prst.mjs <pasta> --json saida/                   grava cada preset convertido em JSON (formato do app)
//
// Copyright (c) 2026 David Falcão Neto. Licença MIT.
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createRequire } from 'node:module';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(ROOT, 'app');
const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: { render: { type: 'boolean', default: false }, json: { type: 'string' }, quiet: { type: 'boolean', default: false } },
});
if (!positionals.length) {
  console.error('uso: node tools/prst.mjs <arquivo.prst | pasta> [...] [--render] [--json pasta]');
  process.exit(2);
}

// Empacota o conversor TypeScript do app com o esbuild que o Vite já instalou.
const esbuild = createRequire(join(APP, 'package.json'))('esbuild');
const bundled = await esbuild.build({
  stdin: {
    contents: `export { parsePrst } from './src/prst/prst.ts'; export { convertPrst } from './src/prst/convert.ts';
               export { chainProblem } from './src/catalog/catalog.ts';`,
    resolveDir: APP,
    loader: 'ts',
  },
  bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'warning',
});
const tmp = join(ROOT, 'build', 'prst-bundle.mjs');
mkdirSync(dirname(tmp), { recursive: true });
writeFileSync(tmp, bundled.outputFiles[0].text);
const { parsePrst, convertPrst, chainProblem } = await import(pathToFileURL(tmp).href);

const files = [];
const walk = (p) => {
  if (statSync(p).isDirectory()) for (const f of readdirSync(p).sort()) walk(join(p, f));
  else if (/\.prst$/i.test(p)) files.push(p);
};
positionals.forEach((p) => walk(resolve(p)));

let core, applyPreset, prepareIr, catalog, irs, tone;
if (opt.render) {
  const glue = await import(pathToFileURL(join(APP, 'public', 'core-glue.js')).href);
  applyPreset = glue.applyPreset;
  prepareIr = glue.prepareIr;
  core = await glue.instantiateCore(readFileSync(join(APP, 'public', 'pedal_core.wasm')));
  catalog = JSON.parse(readFileSync(join(APP, 'src', 'catalog', 'effects.json'), 'utf8'));
  // IR embutido (PCM 16 bits, 44,1 kHz mono)
  const w = readFileSync(join(APP, 'public', 'irs', 'cookie-monster.wav'));
  let off = 12, data = null, bits = 16, ch = 1;
  while (off + 8 <= w.length) {
    const id = w.toString('ascii', off, off + 4), size = w.readUInt32LE(off + 4);
    if (id === 'fmt ') { ch = w.readUInt16LE(off + 10); bits = w.readUInt16LE(off + 22); }
    if (id === 'data') data = w.subarray(off + 8, off + 8 + size);
    off += 8 + size + (size & 1);
  }
  const bps = bits / 8, n = Math.floor(data.length / (bps * ch));
  const ir = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * bps * ch;
    ir[i] = bits === 24 ? ((data.readInt8(o + 2) << 16) | (data[o + 1] << 8) | data[o]) / 8388608 : bits === 32 ? data.readFloatLE(o) : data.readInt16LE(o) / 32768;
  }
  irs = prepareIr(ir, core.irMaxTaps);
  // tom de teste: acorde de Mi dedilhado, 3 s (mesmo de render.mjs)
  tone = new Float32Array(3 * 44100);
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296) * 2 - 1;
  for (const [f, t0] of [[82.41, 0], [123.47, 0.04], [164.81, 0.08]]) {
    const period = Math.round(44100 / f), line = Float32Array.from({ length: period }, rnd);
    for (let i = Math.round(t0 * 44100), k = 0; i < tone.length; i++, k++) {
      const j = k % period; tone[i] += line[j] * 0.25; line[j] = 0.4985 * (line[j] + line[(j + 1) % period]);
    }
  }
}

const db = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf');
let ok = 0, withNotes = 0, failed = 0, faults = 0, limited = 0;
const peaks = [];
const noteCount = {};
for (const f of files) {
  try {
    const src = parsePrst(readFileSync(f));
    const { preset, notes } = convertPrst(src, basename(f, '.prst'), (t) => chainProblem(t, null));
    ok++;
    if (notes.length) withNotes++;
    for (const n of notes) noteCount[n.replace(/\d+ ms/g, 'N ms').replace(/nº \d+/g, 'nº N')] = (noteCount[n.replace(/\d+ ms/g, 'N ms').replace(/nº \d+/g, 'nº N')] ?? 0) + 1;
    let extra = '';
    if (opt.render) {
      const irMap = {};
      preset.slots.forEach((s, i) => { if (s.ir) irMap[i] = irs; });
      const r = applyPreset(core, preset, catalog, irMap);
      if (!r.ok) throw new Error('núcleo recusou: ' + r.errors.join('; '));
      const out = new Float32Array(tone.length);
      core.process(tone, out);
      let peak = 0;
      for (const v of out) peak = Math.max(peak, Math.abs(v));
      peaks.push(peak);
      faults = core.faults();
      const hits = core.limitHits();
      if (hits) limited++;
      extra = `  pico ${db(peak).padStart(6)} dBFS${hits ? ` · limitador ${((hits / tone.length) * 100).toFixed(1)} %` : ''}`;
    }
    if (opt.json) {
      mkdirSync(opt.json, { recursive: true });
      writeFileSync(join(opt.json, basename(f, '.prst') + '.json'), JSON.stringify(preset, null, 2));
    }
    if (!opt.quiet) {
      const chain = preset.slots.map((s) => catalog?.effects?.[s.type]?.short ?? s.type).join('>');
      console.log(`${src.device.padEnd(5)} ${basename(f).padEnd(30)} ${preset.name.padEnd(16)}${extra}  ${opt.render ? chain : preset.slots.length + ' blocos'}`);
      for (const n of notes) console.log(`        · ${n}`);
    }
  } catch (err) {
    failed++;
    console.log(`ERRO  ${f}: ${err.message}`);
  }
}
console.log(`\n${files.length} arquivos: ${ok} convertidos, ${failed} com erro, ${withNotes} com avisos.`);
if (opt.render && peaks.length) {
  const s = [...peaks].sort((a, b) => a - b);
  console.log(`pico de saída: mín ${db(s[0])}, mediana ${db(s[Math.floor(s.length / 2)])}, máx ${db(s.at(-1))} dBFS · ${limited} preset(s) acionaram o limitador · falhas da engine: ${faults}`);
}
const top = Object.entries(noteCount).sort((a, b) => b[1] - a[1]);
if (top.length) {
  console.log('avisos mais comuns:');
  for (const [n, c] of top.slice(0, 12)) console.log(`  ${String(c).padStart(4)}× ${n}`);
}
process.exit(failed ? 1 : 0);
