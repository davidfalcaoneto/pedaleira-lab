// Nomes de modelos para exibir nos blocos (ex.: "Green OD ≈ SCREAM").
// Os nomes NÃO vêm com o app: o usuário carrega um arquivo do próprio computador, e eles ficam só no navegador dele.
// Formatos aceitos:
//   - catálogo do valeton-gp50 (patch/fxid_ring*.json): { "<id decimal>": { "name": "...", "fxtitle": "...", ... } }
//   - mapa simples: { "<id decimal ou 0x...>": "Nome" }
import type { SlotState } from '../presets/presets';
import { originOf } from './convert';

export type NameMap = Record<number, string>;

const KEY = 'pedaleira-lab.model-names.v1';
const KEY_ON = 'pedaleira-lab.model-names.on';

export function loadNames(): NameMap {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw) as Record<string, string>;
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [Number(k), v]));
  } catch {
    return {};
  }
}

export function saveNames(map: NameMap): void {
  try {
    if (Object.keys(map).length) localStorage.setItem(KEY, JSON.stringify(map));
    else localStorage.removeItem(KEY);
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}

export function loadNamesOn(): boolean {
  try {
    return localStorage.getItem(KEY_ON) !== '0';
  } catch {
    return true;
  }
}

export function saveNamesOn(on: boolean): void {
  try {
    localStorage.setItem(KEY_ON, on ? '1' : '0');
  } catch {
    /* idem */
  }
}

/** Lê um arquivo de nomes num dos formatos aceitos. Junta catálogos de GP-5 e GP-50 se carregados em sequência. */
export function parseNamesFile(text: string): NameMap {
  const data = JSON.parse(text) as Record<string, unknown>;
  const out: NameMap = {};
  for (const [k, v] of Object.entries(data)) {
    const id = /^0x/i.test(k) ? parseInt(k, 16) : Number(k);
    if (!Number.isFinite(id)) continue;
    let name: string | undefined;
    if (typeof v === 'string') name = v;
    else if (v && typeof v === 'object') {
      const e = v as { name?: unknown; fxtitle?: unknown };
      name = typeof e.name === 'string' && e.name.trim() ? e.name : typeof e.fxtitle === 'string' ? e.fxtitle : undefined;
    }
    name = name?.trim();
    if (name && name.toLowerCase() !== 'empty') out[id >>> 0] = name.slice(0, 20);
  }
  if (!Object.keys(out).length) throw new Error('nenhum nome reconhecido no arquivo');
  return out;
}

/** Nome similar para o bloco, se houver e se a exibição estiver ligada. */
export function similarName(slot: SlotState | undefined, names: NameMap, on: boolean): string | undefined {
  if (!on || !slot) return undefined;
  const id = originOf(slot);
  return id === undefined ? undefined : names[id];
}
