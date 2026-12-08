// Knob de valor: arraste na vertical (Shift = ajuste fino), roda do mouse, setas do teclado, duplo clique volta ao padrão.
import { useRef } from 'react';

interface Props {
  value: number;
  min: number;
  max: number;
  step?: number;
  initial?: number;
  label: string;
  display: string;
  color?: string;
  size?: number;
  onChange: (v: number) => void;
}

const SWEEP = 270; // graus de curso
const START = -135;

export function Knob({ value, min, max, step = 1, initial, label, display, color = '#42dde5', size = 64, onChange }: Props) {
  const drag = useRef<{ y: number; v: number } | null>(null);
  const range = max - min || 1;
  const t = (value - min) / range;
  const angle = START + t * SWEEP;

  const set = (v: number) => {
    const q = Math.round(v / step) * step;
    const c = Math.max(min, Math.min(max, q));
    if (c !== value) onChange(c);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, v: value };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const px = drag.current.y - e.clientY;
    const perPx = (range / 180) * (e.shiftKey ? 0.15 : 1);
    set(drag.current.v + px * perPx);
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const onWheel = (e: React.WheelEvent) => {
    set(value + (e.deltaY < 0 ? 1 : -1) * Math.max(step, Math.round(range / 100)) * (e.shiftKey ? 0.2 : 1));
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const big = Math.max(step, Math.round(range / 20));
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') set(value + (e.shiftKey ? big : step));
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') set(value - (e.shiftKey ? big : step));
    else if (e.key === 'Home') set(min);
    else if (e.key === 'End') set(max);
    else return;
    e.preventDefault();
  };

  const r = size / 2;
  const arc = (from: number, to: number, radius: number) => {
    const p = (deg: number) => {
      const a = ((deg - 90) * Math.PI) / 180;
      return `${r + radius * Math.cos(a)} ${r + radius * Math.sin(a)}`;
    };
    const large = to - from > 180 ? 1 : 0;
    return `M ${p(from)} A ${radius} ${radius} 0 ${large} 1 ${p(to)}`;
  };

  return (
    <div className="knob" style={{ width: size + 16 }}>
      <svg
        width={size}
        height={size}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={display}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
        onDoubleClick={() => initial !== undefined && set(initial)}
      >
        <path d={arc(START, START + SWEEP, r - 4)} className="knob-track" />
        {t > 0.001 && <path d={arc(START, angle, r - 4)} stroke={color} className="knob-fill" />}
        <circle cx={r} cy={r} r={r - 11} className="knob-body" />
        <line
          x1={r}
          y1={r}
          x2={r + (r - 15) * Math.sin((angle * Math.PI) / 180)}
          y2={r - (r - 15) * Math.cos((angle * Math.PI) / 180)}
          className="knob-pointer"
        />
      </svg>
      <div className="knob-label">{label}</div>
      <div className="knob-value">{display}</div>
    </div>
  );
}
