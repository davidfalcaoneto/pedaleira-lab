// Seletor de efeito por categoria. Tipos que estourariam os limites de memória do pedal aparecem desabilitados.
import { useState } from 'react';
import { EMPTY, categories, categoryColors, effectOf, picker } from '../catalog/catalog';

interface Props {
  title: string;
  /** Devolve o motivo se o tipo não cabe na cadeia, ou null. */
  problemFor: (type: number) => string | null;
  onPick: (type: number) => void;
  onClose: () => void;
}

export function EffectPicker({ title, problemFor, onPick, onClose }: Props) {
  const [cat, setCat] = useState(0);
  const types = picker[cat].filter((t) => t !== EMPTY);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button onClick={onClose} aria-label="Fechar">✕</button>
        </div>
        <div className="picker-cats">
          {categories.map((c, i) => (
            <button
              key={c}
              className={i === cat ? 'active' : ''}
              style={{ '--cat-color': categoryColors[i] } as React.CSSProperties}
              onClick={() => setCat(i)}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="picker-list">
          {types.map((t) => {
            const fx = effectOf(t)!;
            const problem = problemFor(t);
            return (
              <button
                key={t}
                className="picker-item"
                disabled={!!problem}
                title={problem ?? fx.name}
                style={{ '--cat-color': categoryColors[fx.category] } as React.CSSProperties}
                onClick={() => onPick(t)}
              >
                <span className="picker-short">{fx.short}</span>
                <span className="picker-name">{fx.name}</span>
                {problem && <span className="picker-problem">{problem}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
