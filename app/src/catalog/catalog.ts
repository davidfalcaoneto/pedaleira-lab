// Catálogo de efeitos (gerado de effects.json pelo wasm/build.sh) e regras de montagem da cadeia.
import raw from './effects.json';

export interface ParamDef {
  name: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  initial: number;
  scale: number;
  labels?: string[];
}

export interface EffectDef {
  id: number;
  short: string;
  name: string;
  category: number;
  params: ParamDef[];
}

interface RawCatalog {
  categories: string[];
  colors: string[];
  picker: number[][];
  effects: Record<string, Omit<EffectDef, 'id'>>;
}

const data = raw as RawCatalog;

export const EMPTY = 255;
export const categories = data.categories;
export const categoryColors = data.colors;
/** Tipos por categoria, na ordem do seletor do pedal (255 = slot vazio). */
export const picker = data.picker;
export const effects: Record<number, EffectDef> = Object.fromEntries(
  Object.entries(data.effects).map(([id, e]) => [Number(id), { ...e, id: Number(id) }]),
);
export const rawCatalog = data;

export function effectOf(type: number): EffectDef | undefined {
  return effects[type];
}

export function colorOf(type: number): string {
  const e = effects[type];
  return e ? categoryColors[e.category] : '#4a4f57';
}

/** Valor do parâmetro como o pedal mostra: rótulo, ou número na escala com a unidade. */
export function formatValue(p: ParamDef, knob: number): string {
  if (p.labels) return p.labels[knob - p.min] ?? String(knob);
  const v = knob / p.scale;
  const digits = p.scale >= 100 ? 2 : p.scale >= 10 ? 1 : 0;
  const unit = p.unit ? ` ${p.unit}` : '';
  return `${v.toFixed(digits)}${unit}`;
}

export function clampKnob(p: ParamDef, v: number): number {
  return Math.max(p.min, Math.min(p.max, Math.round(v)));
}

/** Limites de memória por classe, vindos do próprio núcleo (mensagem 'ready' do worklet). */
export interface CoreInfo {
  version: number;
  sampleRate: number;
  slotCount: number;
  irMaxTaps: number;
  /** workspace[type]: 0 nenhuma, 1 IR, 2 delay, 3 modulação, 4 reverb */
  workspace: number[];
  /** capacity[classe] */
  capacity: number[];
}

export const workspaceNames = ['', 'IR', 'delay', 'modulação', 'reverb'];

/** Limites usados antes de o núcleo carregar (iguais aos do Frost em engine/metadata.h); a mensagem 'ready' do
 *  worklet traz os valores do próprio núcleo e substitui estes. */
const WORKSPACE_BY_TYPE: Record<number, number> = {
  3: 1,
  5: 2, 17: 2, 18: 2, 42: 2, 60: 2,
  6: 3, 7: 3, 22: 3, 23: 3, 24: 3, 26: 3, 28: 3, 33: 3, 34: 3,
  8: 4, 19: 4, 20: 4,
};
export const DEFAULT_CORE_INFO: CoreInfo = {
  version: 0,
  sampleRate: 44100,
  slotCount: 9,
  irMaxTaps: 512,
  workspace: Array.from({ length: 68 }, (_, t) => WORKSPACE_BY_TYPE[t] ?? 0),
  capacity: [0, 2, 1, 2, 1],
};

/** Diz se a cadeia cabe nos limites do pedal. Devolve a mensagem de erro, ou null se cabe. */
export function chainProblem(types: number[], coreInfo: CoreInfo | null): string | null {
  const info = coreInfo ?? DEFAULT_CORE_INFO;
  if (types.length > info.slotCount) return `no máximo ${info.slotCount} slots`;
  const used = [0, 0, 0, 0, 0];
  for (const t of types) if (t !== EMPTY) used[info.workspace[t] ?? 0]++;
  for (let k = 1; k <= 4; k++) {
    if (used[k] > info.capacity[k]) return `no máximo ${info.capacity[k]} efeito(s) de ${workspaceNames[k]} por cadeia`;
  }
  return null;
}
