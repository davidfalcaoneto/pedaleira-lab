// A cadeia de sinal na tela grande: blocos com ícone e cor da categoria (como no editor da GP-5), ligados por um cabo,
// da entrada para a saída. Clique seleciona, duplo clique liga/desliga, "+" inclui no fim.
// Com nomes similares ligados, o bloco mostra o nome similar e, menor, o modelo do app (≈).
import { categories, colorOf, effectOf } from '../catalog/catalog';
import type { SlotState } from '../presets/presets';
import { BlockIcon } from './BlockIcon';

interface Props {
  slots: SlotState[];
  selected: number;
  maxSlots: number;
  nameOf: (i: number) => string | undefined;
  /** footswitch do modo STOMP (0–3) de cada bloco, ou -1 */
  fsOf: (i: number) => number;
  onSelect: (i: number) => void;
  onToggle: (i: number) => void;
  onAdd: () => void;
}

export function ChainView({ slots, selected, maxSlots, nameOf, fsOf, onSelect, onToggle, onAdd }: Props) {
  return (
    <div className="grid" role="list" aria-label="Cadeia de sinal">
      <div className="grid-wire" aria-hidden />
      <div className="grid-node" aria-label="Entrada">IN</div>
      {slots.map((s, i) => {
        const fx = effectOf(s.type);
        const color = colorOf(s.type);
        const similar = nameOf(i);
        const fs = fsOf(i);
        return (
          <button
            key={i}
            role="listitem"
            className={`block${i === selected ? ' selected' : ''}${s.on ? '' : ' off'}`}
            style={{ '--c': color } as React.CSSProperties}
            onClick={() => onSelect(i)}
            onDoubleClick={() => onToggle(i)}
            title={
              fx
                ? `${similar ? `${similar} ≈ ` : ''}${fx.name} — ${categories[fx.category]} (duplo clique liga/desliga)`
                : 'vazio'
            }
            aria-pressed={i === selected}
          >
            <span className="block-num">{i + 1}</span>
            <BlockIcon type={s.type} />
            <span className={`block-name${similar ? ' similar' : ''}`}>{similar ?? fx?.short ?? '—'}</span>
            {similar && fx && <span className="block-approx">≈ {fx.short}</span>}
            {fs >= 0 && (
              <span className="block-fs" title={`Footswitch ${'ABCD'[fs]} no modo STOMP`}>
                {'ABCD'[fs]}
              </span>
            )}
            <span className="block-led" aria-label={s.on ? 'ligado' : 'desligado'} />
          </button>
        );
      })}
      {slots.length < maxSlots && (
        <button className="block block-add" onClick={onAdd} aria-label="Incluir bloco no fim da cadeia">
          +
        </button>
      )}
      <div className="grid-node" aria-label="Saída">OUT</div>
    </div>
  );
}
