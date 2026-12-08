// "Salvar como…": nome e posição (banco + footswitch A–D) do novo preset.
// Posição ocupada por um preset seu: ele é substituído. Por um de fábrica: o de fábrica vai para o fim da lista.
import { useState } from 'react';
import { BANK_SIZE, posLabel } from '../presets/layout';

export interface Occupant {
  name: string;
  factory: boolean;
}

interface Props {
  initialName: string;
  initialPos: number;
  bankCount: number;
  occupantAt: (pos: number) => Occupant | null;
  onSave: (name: string, pos: number) => void;
  onClose: () => void;
}

const LETTERS = ['A', 'B', 'C', 'D'];

export function SaveDialog({ initialName, initialPos, bankCount, occupantAt, onSave, onClose }: Props) {
  const [name, setName] = useState(initialName);
  const [pos, setPos] = useState(initialPos);
  const bank = Math.floor(pos / BANK_SIZE);
  const occ = occupantAt(pos);
  const valid = name.trim().length > 0;
  const submit = () => valid && onSave(name.trim().slice(0, 24), pos);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal save" role="dialog" aria-label="Salvar preset" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Salvar preset</h2>
          <button onClick={onClose} aria-label="Fechar">✕</button>
        </div>
        <div className="midi-body">
          <label className="save-field">
            <small>NOME</small>
            <input
              autoFocus
              value={name}
              maxLength={24}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
                if (e.key === 'Escape') onClose();
              }}
            />
          </label>

          <label className="save-field">
            <small>BANCO</small>
            <select value={bank} onChange={(e) => setPos(Number(e.target.value) * BANK_SIZE + (pos % BANK_SIZE))}>
              {Array.from({ length: bankCount + 1 }, (_, b) => (
                <option key={b} value={b}>
                  Banco {b + 1}
                  {b === bankCount ? ' (novo)' : ''}
                </option>
              ))}
            </select>
          </label>

          <div className="save-slots" role="radiogroup" aria-label="Footswitch">
            {LETTERS.map((l, k) => {
              const p = bank * BANK_SIZE + k;
              const o = occupantAt(p);
              return (
                <button
                  key={l}
                  role="radio"
                  aria-checked={p === pos}
                  className={`save-slot${p === pos ? ' on' : ''}${o ? '' : ' empty'}`}
                  onClick={() => setPos(p)}
                >
                  <strong>{posLabel(p)}</strong>
                  <span>{o ? o.name : 'vazio'}</span>
                  {o?.factory && <small>fábrica</small>}
                </button>
              );
            })}
          </div>

          <p className={`midi-tip${occ && !occ.factory ? ' bad' : ''}`}>
            {!occ
              ? `Salva em ${posLabel(pos)}, que está vazia.`
              : occ.factory
                ? `${posLabel(pos)} tem "${occ.name}" (fábrica): ele vai para o fim da lista.`
                : `Substitui "${occ.name}" em ${posLabel(pos)}. O preset antigo é apagado.`}
          </p>

          <div className="midi-row">
            <button className="primary" onClick={submit} disabled={!valid}>
              Salvar em {posLabel(pos)}
            </button>
            <button onClick={onClose}>Cancelar</button>
          </div>
        </div>
      </div>
    </div>
  );
}
