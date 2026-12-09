// Seletor de efeito por categoria. Tipos que estourariam os limites de memória do pedal aparecem desabilitados.
import { useEffect, useRef, useState } from 'react';
import { EMPTY, categories, categoryColors, effectOf, picker } from '../catalog/catalog';

interface Props {
  title: string;
  /** Devolve o motivo se o tipo não cabe na cadeia, ou null. */
  problemFor: (type: number) => string | null;
  onPick: (type: number) => void;
  onClose: () => void;
  /** efeito atual do bloco: abre na categoria dele, marcado e visível */
  current?: number;
}

export function EffectPicker({ title, problemFor, onPick, onClose, current }: Props) {
  const curFx = current !== undefined ? effectOf(current) : undefined;
  const [cat, setCat] = useState(curFx?.category ?? 0);
  const types = picker[cat].filter((t) => t !== EMPTY);
  const currentRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'center' });
    currentRef.current?.focus();
  }, [cat]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal picker" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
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
            const isCurrent = t === current;
            const problem = isCurrent ? null : problemFor(t);
            return (
              <button
                key={t}
                ref={isCurrent ? currentRef : undefined}
                className={`picker-item${isCurrent ? ' current' : ''}`}
                aria-current={isCurrent || undefined}
                disabled={!!problem}
                title={problem ?? fx.name}
                style={{ '--cat-color': categoryColors[fx.category] } as React.CSSProperties}
                onClick={() => onPick(t)}
              >
                <span className="picker-short">
                  {fx.short}
                  {isCurrent && <em className="picker-now">atual</em>}
                </span>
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
