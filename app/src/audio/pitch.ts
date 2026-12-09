// Detector de afinação (método YIN: diferença quadrática normalizada + interpolação parabólica). Código próprio.
// Faixa 55–1400 Hz: cobre do Lá grave (baixo de 5 cordas / guitarra de 7 cordas) até as notas agudas da guitarra.

const MIN_HZ = 55;
const MAX_HZ = 1400;
const THRESHOLD = 0.12;
/** Abaixo disso (RMS) é silêncio ou ruído: não mostra nota. */
const GATE_RMS = 0.006;

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export interface Pitch {
  hz: number;
  /** nome da nota mais próxima, com oitava (ex.: E2) */
  note: string;
  /** desvio em cents (−50 a +50) */
  cents: number;
}

/** Frequência fundamental de um trecho de áudio, ou null (silêncio, ruído ou sem periodicidade clara). */
export function detectPitch(x: Float32Array, sampleRate: number): number | null {
  let rms = 0;
  for (let i = 0; i < x.length; i++) rms += x[i] * x[i];
  if (Math.sqrt(rms / x.length) < GATE_RMS) return null;

  const tauMin = Math.floor(sampleRate / MAX_HZ);
  const tauMax = Math.min(Math.ceil(sampleRate / MIN_HZ), Math.floor(x.length / 2));
  const w = x.length - tauMax;
  const d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let j = 0; j < w; j++) {
      const diff = x[j] - x[j + tau];
      sum += diff * diff;
    }
    d[tau] = sum;
  }
  // diferença normalizada pela média acumulada
  let running = 0;
  d[0] = 1;
  for (let tau = 1; tau <= tauMax; tau++) {
    running += d[tau];
    d[tau] = running > 0 ? (d[tau] * tau) / running : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < THRESHOLD) {
      while (t + 1 <= tauMax && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) return null;
  // interpolação parabólica em volta do mínimo
  const a = d[tau - 1] ?? d[tau];
  const b = d[tau];
  const c = d[tau + 1] ?? d[tau];
  const den = a + c - 2 * b;
  const shift = den !== 0 ? (a - c) / (2 * den) : 0;
  return sampleRate / (tau + shift);
}

/** Nota mais próxima e desvio em cents, com a referência do Lá (A4) em `ref` Hz. */
export function toPitch(hz: number, ref = 440): Pitch {
  const midi = 69 + 12 * Math.log2(hz / ref);
  const n = Math.round(midi);
  return {
    hz,
    note: `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`,
    cents: Math.round((midi - n) * 100),
  };
}
