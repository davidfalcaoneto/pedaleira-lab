// Fileira de 4 footswitches (A–D, como na Chocolate Plus), cada um com display de nome e anel de LED.
// PRESET: os 4 presets do banco. STOMP: liga/desliga 4 blocos da cadeia.

export interface FootswitchInfo {
  label: string;
  sub: string;
  color: string;
  active: boolean;
  disabled?: boolean;
}

interface Props {
  switches: FootswitchInfo[];
  onPress: (i: number) => void;
}

const LETTERS = ['A', 'B', 'C', 'D'];

export function FootswitchRow({ switches, onPress }: Props) {
  return (
    <div className="fs-row">
      {switches.map((s, i) => (
        <div key={i} className={`fs${s.active ? ' active' : ''}${s.disabled ? ' disabled' : ''}`} style={{ '--c': s.color } as React.CSSProperties}>
          <div className="fs-strip" aria-hidden>
            <span className="fs-letter">{LETTERS[i]}</span>
            <span className="fs-label">{s.label}</span>
            <span className="fs-sub">{s.sub}</span>
          </div>
          <button
            className="fs-switch"
            onClick={() => onPress(i)}
            disabled={s.disabled}
            aria-pressed={s.active}
            aria-label={`Footswitch ${LETTERS[i]}: ${s.label}`}
          >
            <span className="fs-ring" />
            <span className="fs-cap" />
          </button>
        </div>
      ))}
    </div>
  );
}
