// Presets: formato JSON próprio, padrões de fábrica em defaults/*.json e presets do usuário no navegador.
import { EMPTY, effectOf } from '../catalog/catalog';

export interface SlotState {
  type: number;
  on: boolean;
  knobs: number[];
  /** Nome do IR (arquivo em public/irs/ ou carregado pelo usuário), só para slots de IR. */
  ir?: string;
  /** Identificador do modelo de origem quando o bloco veio de um .prst (para mostrar o nome similar). */
  origin?: number;
  /** Footswitch (0–3 = A–D) que liga/desliga este bloco no modo STOMP, quando o preset usa atribuição manual. */
  fs?: number;
}

export interface Preset {
  /** Identificador fixo (não muda com o nome nem com a posição no banco). */
  id?: string;
  name: string;
  slots: SlotState[];
  /** true: o modo STOMP usa o `fs` de cada bloco; ausente: os 4 primeiros blocos que não são amp nem gabinete. */
  manualStomps?: boolean;
}

let idCounter = 0;
/** ID novo para um preset do usuário. */
export function newPresetId(): string {
  idCounter += 1;
  return `u-${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const factoryModules = import.meta.glob<Preset>('./defaults/*.json', { eager: true, import: 'default' });

/** Completa knobs ausentes com os valores iniciais do catálogo. */
export function normalizePreset(p: Preset): Preset {
  return {
    ...(typeof p.id === 'string' ? { id: p.id } : {}),
    name: p.name ?? 'Sem nome',
    ...(p.manualStomps ? { manualStomps: true } : {}),
    slots: (p.slots ?? []).map((s) => {
      const fx = effectOf(s.type);
      const knobs = fx ? fx.params.map((d, k) => s.knobs?.[k] ?? d.initial) : [];
      return {
        type: s.type,
        on: s.on !== false,
        knobs,
        ...(s.ir ? { ir: s.ir } : {}),
        ...(typeof s.origin === 'number' ? { origin: s.origin } : {}),
        ...(typeof s.fs === 'number' && s.fs >= 0 && s.fs < 4 ? { fs: s.fs } : {}),
      };
    }),
  };
}

export const factoryPresets: Preset[] = Object.keys(factoryModules)
  .sort()
  .map((k) => ({ ...normalizePreset(factoryModules[k]), id: `f-${k.replace(/^.*\//, '').replace(/\.json$/, '')}` }));

export function newSlot(type: number): SlotState {
  const fx = effectOf(type);
  return { type, on: type !== EMPTY, knobs: fx ? fx.params.map((p) => p.initial) : [] };
}

const STORAGE_KEY = 'pedaleira-lab.user-presets.v1';

export function loadUserPresets(): Preset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = (JSON.parse(raw) as Preset[]).map(normalizePreset);
    // Presets sem ID (salvos antes dos IDs) ou com ID repetido ganham um ID determinístico, derivado da posição na
    // lista: se a gravação falhar, o próximo carregamento gera o mesmo ID e o mapa de bancos continua valendo.
    const seen = new Set<string>();
    let changed = false;
    list.forEach((p, i) => {
      if (!p.id || seen.has(p.id)) {
        p.id = `u-legacy-${i}`;
        changed = true;
      }
      seen.add(p.id);
    });
    if (changed) saveUserPresets(list);
    return list;
  } catch {
    return [];
  }
}

/** Grava os presets do usuário no navegador. false: não coube ou o armazenamento está bloqueado. */
export function saveUserPresets(list: Preset[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function downloadPreset(p: Preset): void {
  const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${p.name.replace(/[^\w\- ]+/g, '_') || 'preset'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function readPresetFile(file: File): Promise<Preset> {
  return normalizePreset(JSON.parse(await file.text()) as Preset);
}
