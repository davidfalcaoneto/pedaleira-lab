// Página do bloco selecionado na tela grande: cabeçalho com liga/desliga e ferramentas, knobs grandes para valores
// contínuos, seletores para escolhas, e o IR quando o bloco é o gabinete.
import { categories, colorOf, effectOf, formatValue } from '../catalog/catalog';
import type { SlotState } from '../presets/presets';
import { BlockIcon } from './BlockIcon';
import { Knob } from './Knob';

const IR_TYPE = 3;

interface Props {
  slot: SlotState | undefined;
  /** nome similar a mostrar no título (opcional) */
  similar?: string;
  index: number;
  count: number;
  activeParam: number | null;
  /** footswitch do modo STOMP deste bloco (0–3), ou -1 */
  fs: number;
  manualStomps: boolean;
  onFs: (fs: number | null) => void;
  onFsAuto: () => void;
  irNames: string[];
  onKnob: (param: number, value: number) => void;
  onToggle: () => void;
  onMove: (dir: -1 | 1) => void;
  onReplace: () => void;
  onRemove: () => void;
  onIr: (name: string) => void;
  onIrFile: (file: File) => void;
  /** apaga do navegador um IR carregado pelo usuário */
  onIrForget: (name: string) => void;
}

export function ParamPanel(props: Props) {
  const { slot, similar, index, count, activeParam, fs, manualStomps, onFs, onFsAuto, irNames, onKnob, onToggle, onMove, onReplace, onRemove, onIr, onIrFile, onIrForget } = props;
  const fx = slot ? effectOf(slot.type) : undefined;
  if (!slot || !fx) return <div className="page page-empty">Toque em + para incluir o primeiro bloco.</div>;
  const color = colorOf(slot.type);

  return (
    <div className="page" style={{ '--c': color } as React.CSSProperties}>
      <div className="page-head">
        <button className={`page-power${slot.on ? ' on' : ''}`} onClick={onToggle} aria-pressed={slot.on} aria-label="Liga/desliga o bloco">
          <BlockIcon type={slot.type} size={24} />
        </button>
        <div className="page-title">
          <strong>{similar ?? fx.short}</strong>
          <span>
            {similar ? `≈ ${fx.short} · ` : ''}
            {fx.name} · {categories[fx.category]}
          </span>
        </div>
        <div className="page-fs" role="radiogroup" aria-label="Footswitch no modo STOMP">
          <small title="Footswitch que liga/desliga este bloco no modo STOMP">STOMP</small>
          <div className="seg mini">
            {['—', 'A', 'B', 'C', 'D'].map((l, k) => {
              const v = k - 1;
              const on = fs === v;
              return (
                <button
                  key={l}
                  role="radio"
                  aria-checked={on}
                  className={on ? 'on' : ''}
                  onClick={() => !on && onFs(v < 0 ? null : v)}
                  title={v < 0 ? 'Nenhum footswitch' : `Footswitch ${l} (pode dividir com outros blocos)`}
                >
                  {l}
                </button>
              );
            })}
          </div>
          {manualStomps ? (
            <button className="mini" onClick={onFsAuto} title="Volta à escolha automática: os 4 primeiros blocos que não são amp nem gabinete">
              Auto
            </button>
          ) : (
            <span className="page-fs-auto" title="Escolha automática; mude uma letra para escolher à mão">auto</span>
          )}
        </div>
        <div className="page-tools">
          <button onClick={() => onMove(-1)} disabled={index === 0} aria-label="Mover para a esquerda">◀</button>
          <button onClick={() => onMove(1)} disabled={index === count - 1} aria-label="Mover para a direita">▶</button>
          <button onClick={onReplace} title="Trocar o efeito deste bloco">Edit</button>
          <button onClick={onRemove} title="Tirar este bloco da cadeia">Clear</button>
        </div>
      </div>

      <div className={`page-body${slot.on ? '' : ' dim'}`}>
        {fx.params.map((p, k) => {
          const v = slot.knobs[k] ?? p.initial;
          const active = activeParam === k ? ' active' : '';
          if (p.labels) {
            return (
              <div key={k} className={`switch${active}`}>
                <div className="knob-label">{p.name}</div>
                <div className="switch-options">
                  {p.labels.map((l, i) => (
                    <button key={l} className={v === p.min + i ? 'on' : ''} onClick={() => onKnob(k, p.min + i)}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            );
          }
          return (
            <div key={k} className={`param${active}`}>
              <Knob
                value={v}
                min={p.min}
                max={p.max}
                step={1}
                initial={p.initial}
                label={p.name}
                display={formatValue(p, v)}
                color={color}
                size={70}
                onChange={(nv) => onKnob(k, nv)}
              />
            </div>
          );
        })}
        {slot.type === IR_TYPE && (
          <div className="ir-picker">
            <div className="knob-label">IR DO GABINETE</div>
            <select value={slot.ir ?? ''} onChange={(e) => onIr(e.target.value)}>
              <option value="">(nenhum: passa direto)</option>
              {irNames.map((n, i) => (
                <option key={n} value={n}>
                  {n}
                  {i === 0 ? ' (embutido)' : ''}
                </option>
              ))}
              {slot.ir && !irNames.includes(slot.ir) && <option value={slot.ir}>{slot.ir} (não carregado)</option>}
            </select>
            <label className="file-button">
              Carregar WAV…
              <input
                type="file"
                accept=".wav,audio/wav"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onIrFile(f);
                  e.target.value = '';
                }}
              />
            </label>
            {slot.ir && irNames.indexOf(slot.ir) > 0 && (
              <button className="mini" onClick={() => onIrForget(slot.ir!)}>
                Apagar este IR do navegador
              </button>
            )}
            <small>
              Usa as primeiras 512 amostras a 44,1 kHz, como no pedal. Os IRs carregados ficam guardados neste navegador.
            </small>
          </div>
        )}
      </div>
    </div>
  );
}
