// Converte um .prst lido (prst.ts) num preset do app, trocando cada bloco pelo modelo Frost mais próximo.
//
// A tabela abaixo é nossa: para cada identificador numérico de modelo, o tipo Frost escolhido e como cada parâmetro
// do arquivo (pela posição) vira um knob do Frost. Não contém nomes, textos, IRs nem algoritmos da Valeton.
// O som é aproximado: são outros modelos, com a mesma estrutura e ajustes equivalentes.
// Cobre os modelos usados nos presets do David (69); os demais aparecem no relatório como "sem equivalente".
import { EMPTY, clampKnob, effectOf } from '../catalog/catalog';
import type { Preset, SlotState } from '../presets/presets';
import type { BlockRole, PrstPreset } from './prst';

const DEFAULT_IR = 'cookie-monster.wav';

// Tipos Frost (IDs estáveis do catálogo)
const T = {
  GATE: 1, IR: 3, CHORUS: 6, SCREAM: 9, BLUESY: 10, MOUSE: 15, DIGI: 17, BBD: 18, SPACE: 19, SPRING: 20,
  PHASE: 21, WARM: 22, JET: 24, WARBLE: 26, TREM: 27, OCTAVE: 28, SQUASH: 29, BLEND: 30, EQ7: 31, ENVWAH: 39,
  TAPE: 42, FACE: 43, ACOUST: 44, US_DLX: 45, US_DBL: 46, CHIME: 47, JAZZ: 48, UK800: 49, CALI: 50,
  ROTARY: 52, BOOST: 57, CALIEQ: 59, PING: 60, SL100: 61, YELLOW: 62,
} as const;

/** Resultado de uma regra: tipo Frost, knobs por índice (ausentes = padrão do catálogo), IR e avisos. */
interface Mapped {
  type: number;
  knobs: Record<number, number>;
  ir?: string;
  notes?: string[];
}
type Rule = (p: number[]) => Mapped;

// ---------- ajudantes de escala ----------
const r = Math.round;
const hz = (v: number) => r(v * 100); // Hz -> knob em centésimos de Hz
const onOff = (v: number) => (r(v) !== 0 ? 1 : 0);
const brightKnob = (v: number) => (r(v) !== 0 ? 75 : 25); // chave liga/desliga -> knob BRIGHT
const eqDb = (v: number, scale: number) => r(v * scale); // -50..50 -> décimos de dB (x1,2: ±6 dB; as faixas largas do EQ-7 se somam)
const eqLevel = (v: number, scale: number) => r((v - 50) * scale); // VOL 50 = 0 dB
const ampLevel = (v: number) => r(v * 0.6); // VOL do amp (típico 70–90) -> LEVEL do Frost (~50)
const cabVol = (v: number) => r(v * 1.6); // VOL 50 do gabinete = VOL 80 do IR
const softLevel = (v: number) => r(50 + (v - 50) * 0.5); // VOL de pedal (50 = unidade) -> LEVEL com metade da excursão

// ---------- regras por família ----------
/** Amp com Gain, Presence, Vol, Bass, Middle, Treble (nesta ordem no arquivo) -> amp Frost de 7 knobs
 *  (GAIN, BASS, MID, TREBLE, BRIGHT/PRESENCE, MASTER, LEVEL). */
const amp6 = (type: number): Rule => (p) => ({
  type,
  knobs: { 0: r(p[0]), 1: r(p[3]), 2: r(p[4]), 3: r(p[5]), 4: r(p[1]), 6: ampLevel(p[2]) },
});

const delay = (type: 'digi' | 'tape' | 'tube' | 'ping' | 'analog'): Rule => (p): Mapped => {
  const mix = r(p[0]);
  const time = r(p[1]);
  const fb = r(p[2]);
  const tail = onOff(p[4]);
  const notes: string[] = [];
  const clampTime = (lo: number, hi: number) => {
    const t = Math.max(lo, Math.min(hi, time));
    if (t !== time) notes.push(`tempo do delay ${time} ms ajustado para ${t} ms (limite do modelo)`);
    return t;
  };
  if (type === 'ping') return { type: T.PING, knobs: { 0: clampTime(20, 400), 1: fb, 2: mix, 4: tail }, notes };
  if (type === 'analog' && time <= 300) return { type: T.BBD, knobs: { 0: clampTime(20, 300), 1: mix, 2: fb, 3: tail }, notes };
  if (type === 'tape' || type === 'tube' || type === 'analog') {
    return {
      type: T.TAPE,
      knobs: { 0: clampTime(20, 800), 1: fb, 2: mix, 3: type === 'tape' ? 35 : 15, 4: type === 'analog' ? 60 : 40, 5: type === 'tube' ? 50 : 30, 6: tail },
      notes,
    };
  }
  return { type: T.DIGI, knobs: { 0: mix, 1: fb, 2: clampTime(13, 800), 5: tail }, notes };
};

/** Reverb com Mix e Decay em posições variáveis -> SPACE no modo indicado (0 ROOM, 1 HALL, 2 PLATE, 3 MOD, 4 SHIMMER). */
const space = (mode: number, decayAt: number, dampAt: number | null, tailAt: number): Rule => (p) => ({
  type: T.SPACE,
  knobs: { 0: r(p[0]), 1: dampAt === null ? 50 : r(100 - p[dampAt]), 2: r(p[decayAt]), 3: mode, 4: onOff(p[tailAt]) },
});

const ir = (note?: string): Rule => (p) => ({ type: T.IR, knobs: { 0: cabVol(p[0]) }, ir: DEFAULT_IR, notes: note ? [note] : [] });

// ---------- a tabela ----------
const MAP: Record<number, Rule> = {
  // pré: compressores e boosts
  0x00000000: (p) => ({ type: T.SQUASH, knobs: { 0: softLevel(p[1]), 1: r(p[0]) } }),
  0x00000001: (p) => ({ type: T.BLEND, knobs: { 0: r(p[0]), 1: softLevel(p[2]) } }),
  0x0000000b: (p) => ({ type: T.BOOST, knobs: { 0: r(p[0] * 2), 1: p[3] > 60 ? 1 : 0 } }),
  0x00000014: (p) => ({ type: T.BOOST, knobs: { 0: r(p[0] * 2) } }),
  0x0000001a: (p) => ({ type: T.BOOST, knobs: { 0: Math.min(200, r(p[0] * 2) + (onOff(p[1]) ? 30 : 0)), 1: onOff(p[2]) } }),
  0x0100000f: (p) => ({ type: T.ENVWAH, knobs: { 0: r(p[0]), 1: r(p[1]), 7: r(p[3]) } }),
  0x01000023: (p) => ({
    type: T.OCTAVE,
    knobs: { 0: r(p[2]), 1: p[1] !== 0 ? r(p[4]) : 0, 2: p[0] !== 0 ? r(p[3]) : 0 },
    notes: ['pitch convertido em oitavador (só oitavas acima/abaixo)'],
  }),

  // ruído
  0x0000001b: (p) => ({ type: T.GATE, knobs: { 0: r(p[0]) } }),

  // EQ: bandas nas frequências mais próximas
  0x01000035: (p) => ({ type: T.EQ7, knobs: { 0: eqDb(p[0], 1.2), 2: eqDb(p[1], 1.2), 3: eqDb(p[2], 1.2), 4: eqDb(p[3], 1.2), 5: eqDb(p[4], 1.2), 7: eqLevel(p[5], 1.2) } }),
  0x01000036: (p) => ({ type: T.EQ7, knobs: { 0: eqDb(p[0], 1.2), 2: eqDb(p[1], 1.2), 3: eqDb(p[2], 1.2), 5: eqDb(p[3], 1.2), 6: eqDb(p[4], 1.2), 7: eqLevel(p[5], 1.2) } }),
  0x0100003a: (p) => ({ type: T.EQ7, knobs: { 0: eqDb(p[0], 1.2), 1: eqDb(p[1], 1.2), 2: eqDb(p[2], 1.2), 3: eqDb(p[3], 1.2), 5: eqDb(p[4], 1.2), 7: eqLevel(p[5], 1.2) } }),
  0x0100003c: (p) => ({ type: T.CALIEQ, knobs: { 0: eqDb(p[0], 1.2), 1: eqDb(p[1], 1.2), 2: eqDb(p[2], 1.2), 3: eqDb(p[3], 1.2), 4: eqDb(p[4], 1.2) } }),

  // drives
  0x03000000: (p) => ({ type: T.SCREAM, knobs: { 0: r(p[0]), 1: r(p[1]), 2: r(p[2]) } }),
  0x03000002: (p) => ({ type: T.BLUESY, knobs: { 0: r(p[0]), 2: r(p[1]) } }),
  0x03000006: (p) => ({ type: T.YELLOW, knobs: { 0: r(p[0]), 1: r(p[1]), 2: r(p[2]) } }),
  0x03000024: (p) => ({ type: T.FACE, knobs: { 0: r(p[0]), 1: r(p[1]) } }),
  0x0300002b: (p) => ({ type: T.MOUSE, knobs: { 0: r(p[0]), 1: r(p[1]), 2: r(p[2]) } }),
  0x03000040: (p) => ({ type: T.BLUESY, knobs: { 0: r(p[0]), 1: r(p[4]), 2: r(p[2]) }, notes: ['drive de baixo trocado por overdrive comum'] }),

  // modulação
  0x04000000: (p) => ({ type: T.WARM, knobs: { 0: hz(p[1]), 1: r(p[0]) } }),
  0x04000008: (p) => ({ type: T.CHORUS, knobs: { 0: hz(p[1]), 1: r(p[0]), 2: 50 } }),
  0x04000011: (p) => ({ type: T.JET, knobs: { 0: r(p[2]), 1: r(p[0]), 2: hz(p[1]), 3: r(p[3]) } }),
  0x04000015: (p) => ({ type: T.ROTARY, knobs: { 0: p[1] > 2 ? 1 : 0, 1: r(p[0]) } }),
  0x04000017: (p) => ({ type: T.WARBLE, knobs: { 0: hz(p[1]), 1: r(p[0]) } }),
  0x04000019: (p) => ({ type: T.PHASE, knobs: { 0: hz(p[0]) } }),
  0x04000021: (p) => ({ type: T.TREM, knobs: { 0: hz(p[1]), 2: r(p[0]) } }),
  0x04000026: (p) => ({ type: T.TREM, knobs: { 0: hz(p[1]), 1: 0, 2: r(p[0]) } }),

  // amps
  0x07000001: (p) => ({ type: T.US_DLX, knobs: { 0: r(p[0]), 3: r(p[1]), 6: ampLevel(p[2]) } }),
  0x07000003: amp6(T.US_DLX),
  0x07000004: (p) => ({ type: T.US_DBL, knobs: { 0: r(p[0]), 1: r(p[2]), 2: r(p[3]), 3: r(p[4]), 4: brightKnob(p[5]), 6: ampLevel(p[1]) } }),
  0x07000014: (p) => ({ type: T.JAZZ, knobs: { 1: r(p[1]), 2: r(p[2]), 3: r(p[3]), 4: brightKnob(p[4]), 6: ampLevel(p[0]) } }),
  0x07000015: (p) => ({ type: T.CHIME, knobs: { 0: r(p[0]), 1: r(p[3]), 2: r(p[4]), 3: r(p[5]), 4: r(100 - p[1]), 6: ampLevel(p[2]) } }),
  0x07000024: amp6(T.US_DLX),
  0x07000027: (p) => ({ type: T.CHIME, knobs: { 0: r(p[0]), 1: r(p[3]), 3: r(p[4]), 4: r(p[1]), 6: ampLevel(p[2]) } }),
  0x07000035: amp6(T.UK800),
  0x07000059: (p) => ({ type: T.SL100, knobs: { 1: r(p[0]), 2: r(p[3]), 3: r(p[4]), 4: r(p[5]), 5: r(p[1]), 7: ampLevel(p[2]) } }),
  0x07000068: amp6(T.CALI),
  0x07000073: (p) => ({ type: T.US_DBL, knobs: { 0: r(p[0]), 1: r(p[1]), 2: r(p[2]), 3: r(p[4]), 6: ampLevel(p[5]) }, notes: ['amp de baixo trocado por amp limpo de guitarra'] }),
  0x07000075: (p) => ({ type: T.US_DBL, knobs: { 1: r(p[1]), 3: r(p[2]), 6: ampLevel(p[0]) }, notes: ['amp de baixo trocado por amp limpo de guitarra'] }),
  0x07000077: (p) => ({ type: T.US_DBL, knobs: { 0: r(p[0]), 1: r(p[2]), 2: r(p[3]), 3: r(p[4]), 6: ampLevel(p[1]) }, notes: ['amp de baixo trocado por amp limpo de guitarra'] }),
  0x0800007a: (p) => ({ type: T.ACOUST, knobs: { 1: r(p[1]), 4: r(p[0]) } }),
  0x0800007b: (p) => ({ type: T.ACOUST, knobs: { 1: r(p[1]), 4: r(p[0]) } }),

  // gabinetes -> bloco IR (os IRs da Valeton não são usados)
  0x0a000001: ir(), 0x0a000009: ir(), 0x0a000011: ir(), 0x0a000012: ir(), 0x0a000019: ir(),
  0x0a000022: ir(), 0x0a000024: ir(), 0x0a00002e: ir(),
  0x0a000016: ir('gabinete de baixo: troque o IR por um de baixo'),
  0x0a000038: ir('gabinete de baixo: troque o IR por um de baixo'),

  // delays
  0x0b000000: delay('digi'),
  0x0b000001: delay('analog'),
  0x0b000002: delay('tape'),
  0x0b000004: delay('ping'),
  0x0b000005: delay('digi'),
  0x0b00000b: delay('tube'),
  0x0b00000d: delay('digi'),

  // reverbs
  0x0c000000: space(0, 2, null, 3),
  0x0c000001: space(1, 2, null, 3),
  0x0c000004: (p) => ({ type: T.SPRING, knobs: { 0: r(p[1] * 0.8), 1: r(p[0] * 0.6), 3: onOff(p[3]) } }),
  0x0c000006: space(4, 1, null, 2),
  0x0c00000b: space(1, 2, 4, 6),
  0x0c00000f: space(2, 2, 4, 6),
  0x0c000010: space(2, 2, null, 6),
  0x0c000015: space(3, 2, 4, 6),
};

const ROLE_PT: Record<BlockRole, string> = {
  NR: 'ruído', PRE: 'pré', DST: 'drive', AMP: 'amp', CAB: 'gabinete', EQ: 'EQ', MOD: 'modulação', DLY: 'delay', RVB: 'reverb', NS: 'captura',
};

const USER_IR_BASE = 0x0a100000;
const ACOUSTIC_CABS = new Set([0x0a00003c, 0x0a00003d]);

export interface ImportResult {
  preset: Preset;
  notes: string[];
}

/** Converte um preset lido. `problem(types)` devolve o motivo se a cadeia não cabe nos limites do núcleo. */
export function convertPrst(src: PrstPreset, fallbackName: string, problem?: (types: number[]) => string | null): ImportResult {
  const notes: string[] = [];
  const slots: (SlotState & { block: number })[] = [];

  for (const k of src.order) {
    const b = src.blocks[k];
    const label = ROLE_PT[b.role];
    if (b.role === 'NS') {
      if (b.captureSlot && b.on) notes.push(`captura nº ${b.captureSlot} (bloco de captura) não importada: não existe no app`);
      continue;
    }
    if (ACOUSTIC_CABS.has(b.model)) {
      notes.push('gabinete acústico omitido (o simulador de violão já faz o papel)');
      continue;
    }
    let rule = MAP[b.model];
    if (!rule && b.model >= USER_IR_BASE && b.model < USER_IR_BASE + 0x100) {
      const n = b.model - USER_IR_BASE + 1;
      rule = ir(`usava o IR do usuário nº ${n} da pedaleira: carregue o mesmo WAV neste bloco`);
    }
    if (!rule) {
      notes.push(`${label}: modelo 0x${b.model.toString(16).padStart(8, '0')} sem equivalente — bloco omitido`);
      continue;
    }
    const m = rule(b.params);
    const fx = effectOf(m.type);
    if (!fx) continue;
    const knobs = fx.params.map((d, i) => clampKnob(d, m.knobs[i] ?? d.initial));
    for (const n of m.notes ?? []) notes.push(`${label}: ${n}`);
    slots.push({ type: m.type, on: b.on, knobs, ...(m.ir ? { ir: m.ir } : {}), origin: b.model, block: k });
  }

  // Limites do núcleo (1 delay, 2 modulações, 1 reverb, 2 IRs, 9 blocos): tira primeiro os blocos desligados do fim.
  if (problem) {
    let why = problem(slots.map((s) => s.type));
    while (why) {
      let drop = -1;
      for (let i = slots.length - 1; i >= 0; i--) if (!slots[i].on) { drop = i; break; }
      if (drop < 0) drop = slots.length - 1;
      const gone = slots.splice(drop, 1)[0];
      notes.push(`${effectOf(gone.type)?.short ?? gone.type} omitido: ${why}`);
      why = slots.length ? problem(slots.map((s) => s.type)) : null;
    }
  }

  // Os knobs já vêm completos (todos os parâmetros do catálogo); o preset sai pronto, sem normalização extra.
  const preset: Preset = {
    name: (src.name || fallbackName).slice(0, 24),
    slots: slots.map((s) => ({ type: s.type, on: s.on, knobs: s.knobs, ...(s.ir ? { ir: s.ir } : {}), origin: s.origin })),
  };
  if (preset.slots.some((s) => s.type === EMPTY)) notes.push('há blocos vazios');
  return { preset, notes };
}

/** Para blocos incluídos à mão: o modelo de origem que a tabela converte para cada tipo Frost (o primeiro da tabela).
 *  Para o SPACE, depende do MODE (0 ROOM, 1 HALL, 2 PLATE, 3 MOD, 4 SHIMMER). */
const SPACE_TYPE = T.SPACE;
const SPACE_BY_MODE: Record<number, number> = { 0: 0x0c000000, 1: 0x0c000001, 2: 0x0c00000f, 3: 0x0c000015, 4: 0x0c000006 };
const TYPE_TO_MODEL: Record<number, number> = (() => {
  const out: Record<number, number> = {};
  const zeros = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const [id, rule] of Object.entries(MAP)) {
    const t = rule(zeros).type;
    if (!(t in out)) out[t] = Number(id);
  }
  return out;
})();

/** Modelo de origem de um bloco: o do arquivo importado, senão o similar pela tabela. */
export function originOf(slot: SlotState): number | undefined {
  if (typeof slot.origin === 'number') return slot.origin;
  if (slot.type === SPACE_TYPE) return SPACE_BY_MODE[slot.knobs[3] ?? 1];
  if (slot.type === T.IR) return undefined; // o som do bloco IR depende do WAV carregado, não de um modelo
  return TYPE_TO_MODEL[slot.type];
}
