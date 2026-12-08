// Onde cada preset fica nos bancos: posição = banco × 4 + footswitch (0 = banco 1, A).
// Sem atribuição manual, a ordem é a da lista (fábrica, depois os do usuário). Com atribuição, o mapa fica no
// navegador; presets novos entram depois da última posição ocupada e posições de presets apagados ficam vazias.
import type { Preset } from './presets';

export const BANK_SIZE = 4;
const STORAGE_KEY = 'pedaleira-lab.layout.v1';

/** Posição → ID do preset (null = vazia). */
export type Layout = (string | null)[];

export function loadLayout(): Layout | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : null)) : null;
  } catch {
    return null;
  }
}

export function saveLayout(l: Layout | null): void {
  try {
    if (l) localStorage.setItem(STORAGE_KEY, JSON.stringify(trimEnd(l)));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}

function trimEnd(l: Layout): Layout {
  let n = l.length;
  while (n > 0 && l[n - 1] === null) n--;
  return l.slice(0, n);
}

/** Layout efetivo: o salvo (sem IDs que não existem mais) + presets ainda sem lugar, no fim; completa o último banco. */
export function resolveLayout(saved: Layout | null, presets: Preset[]): Layout {
  const ids = new Set(presets.map((p) => p.id));
  const seen = new Set<string>();
  const out: Layout = (saved ?? []).map((id) => {
    if (!id || !ids.has(id) || seen.has(id)) return null;
    seen.add(id);
    return id;
  });
  const placed = trimEnd(out);
  for (const p of presets) {
    if (p.id && !seen.has(p.id)) {
      seen.add(p.id);
      placed.push(p.id);
    }
  }
  while (placed.length === 0 || placed.length % BANK_SIZE) placed.push(null);
  return placed;
}

/** Põe o preset `id` na posição `pos`; quem estava lá vai para o lugar antigo dele (troca). */
export function assign(layout: Layout, id: string, pos: number): Layout {
  const out = [...layout];
  while (out.length <= pos) out.push(null);
  const from = out.indexOf(id);
  const occupant = out[pos];
  out[pos] = id;
  if (from >= 0 && from !== pos) out[from] = occupant ?? null;
  return out;
}

export const posLabel = (pos: number) => `${Math.floor(pos / BANK_SIZE) + 1}${'ABCD'[pos % BANK_SIZE]}`;
