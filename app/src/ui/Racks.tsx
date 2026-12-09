// Racks no topo, empilhados como equipamentos de 1U: afinador (lê a entrada antes dos efeitos) e metrônomo
// (cliques direto na saída). As preferências ficam guardadas no navegador.
import { useEffect, useRef, useState } from 'react';
import type { AudioEngine } from '../audio/engine';
import { Metronome } from '../audio/metronome';
import { detectPitch, toPitch, type Pitch } from '../audio/pitch';
import { Knob } from './Knob';

const STORAGE_KEY = 'pedaleira-lab.racks.v1';

interface RackPrefs {
  ref: number;
  mute: boolean;
  bpm: number;
  beats: number;
  vol: number;
}
const DEFAULTS: RackPrefs = { ref: 440, mute: true, bpm: 100, beats: 4, vol: 60 };

function loadPrefs(): RackPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<RackPrefs>;
    return { ...DEFAULTS, ...v };
  } catch {
    return DEFAULTS;
  }
}
function savePrefs(p: RackPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}

interface Props {
  engine: AudioEngine;
  started: boolean;
  /** liga o áudio (precisa de clique do usuário) */
  onStart: () => Promise<void>;
  /** true: a fonte é a entrada ao vivo (o afinador só faz sentido com a guitarra) */
  live: boolean;
}

export function Racks(props: Props) {
  const [prefs, setPrefs] = useState<RackPrefs>(loadPrefs);
  const update = (p: Partial<RackPrefs>) =>
    setPrefs((old) => {
      const n = { ...old, ...p };
      savePrefs(n);
      return n;
    });
  return (
    <div className="racks" aria-label="Racks">
      <TunerRack {...props} prefs={prefs} update={update} />
      <MetronomeRack {...props} prefs={prefs} update={update} />
    </div>
  );
}

type RackChildProps = Props & { prefs: RackPrefs; update: (p: Partial<RackPrefs>) => void };

function RackFrame({ name, on, children }: { name: string; on: boolean; children: React.ReactNode }) {
  return (
    <section className={`rack${on ? ' on' : ''}`} aria-label={name}>
      <span className="rack-ear" aria-hidden>
        <i />
        <i />
      </span>
      <div className="rack-face">
        <div className="rack-name">
          <span className="rack-led" aria-hidden />
          {name}
        </div>
        {children}
      </div>
      <span className="rack-ear" aria-hidden>
        <i />
        <i />
      </span>
    </section>
  );
}

// ---------------- afinador ----------------
const LEDS = 21; // −50 … +50 cents, 5 cents por LED

function TunerRack({ engine, started, onStart, live, prefs, update }: RackChildProps) {
  const [on, setOn] = useState(false);
  const [pitch, setPitch] = useState<Pitch | null>(null);
  const history = useRef<number[]>([]);
  const lastSeen = useRef(0);

  // mute só enquanto o afinador está ligado
  useEffect(() => {
    engine.setMute(on && prefs.mute);
  }, [engine, on, prefs.mute, started]);

  useEffect(() => {
    if (!on || !started) {
      setPitch(null);
      return;
    }
    const analyser = engine.analyser;
    const ctx = engine.context;
    if (!analyser || !ctx) return;
    const buf = new Float32Array(analyser.fftSize);
    const id = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      const hz = detectPitch(buf, ctx.sampleRate);
      const now = performance.now();
      if (hz) {
        lastSeen.current = now;
        const h = [...history.current, hz].slice(-5);
        history.current = h;
        const median = [...h].sort((a, b) => a - b)[h.length >> 1];
        setPitch(toPitch(median, prefs.ref));
      } else if (now - lastSeen.current > 400) {
        history.current = [];
        setPitch(null);
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [engine, on, started, prefs.ref]);

  const toggle = async () => {
    if (!started) await onStart();
    setOn((v) => !v);
  };
  const cents = pitch?.cents ?? 0;
  const inTune = pitch !== null && Math.abs(cents) <= 3;
  const lit = pitch ? Math.round(cents / 5) + (LEDS >> 1) : -1;

  return (
    <RackFrame name="AFINADOR" on={on}>
      <button className={`rack-power${on ? ' on' : ''}`} onClick={() => void toggle()} aria-pressed={on}>
        {on ? 'ON' : 'OFF'}
      </button>
      <div className={`tuner-screen${inTune ? ' in-tune' : ''}`}>
        <span className="tuner-flat" data-on={pitch !== null && cents < -3}>
          ♭
        </span>
        <span className="tuner-note">{pitch ? pitch.note.replace(/\d+$/, '') : on ? '·' : '—'}</span>
        <span className="tuner-oct">{pitch ? pitch.note.match(/\d+$/)?.[0] : ''}</span>
        <span className="tuner-sharp" data-on={pitch !== null && cents > 3}>
          ♯
        </span>
      </div>
      <div className="tuner-meter" aria-label={pitch ? `${cents} cents` : 'sem nota'}>
        <div className="tuner-leds">
          {Array.from({ length: LEDS }, (_, i) => {
            const center = i === LEDS >> 1;
            const cls = i === lit ? (center || inTune ? ' lit ok' : Math.abs(i - (LEDS >> 1)) > 4 ? ' lit bad' : ' lit warm') : '';
            return <i key={i} className={`${center ? 'center' : ''}${cls}`} />;
          })}
        </div>
        <div className="tuner-scale">
          <span>−50</span>
          <span>0</span>
          <span>+50</span>
        </div>
      </div>
      <div className="tuner-info">
        <strong>{pitch ? `${pitch.hz.toFixed(1)} Hz` : '— Hz'}</strong>
        <span>{pitch ? `${cents > 0 ? '+' : ''}${cents} cents` : on && !live ? 'use a entrada ao vivo' : ' '}</span>
      </div>
      <div className="rack-controls">
        <label className="rack-field">
          <small>A4</small>
          <select value={prefs.ref} onChange={(e) => update({ ref: Number(e.target.value) })} aria-label="Referência do Lá">
            {Array.from({ length: 21 }, (_, i) => 430 + i).map((f) => (
              <option key={f} value={f}>
                {f} Hz
              </option>
            ))}
          </select>
        </label>
        <button
          className={`rack-toggle${prefs.mute ? ' on' : ''}`}
          onClick={() => update({ mute: !prefs.mute })}
          aria-pressed={prefs.mute}
          title="Silencia a saída dos efeitos enquanto o afinador está ligado"
        >
          MUTE
        </button>
      </div>
    </RackFrame>
  );
}

// ---------------- metrônomo ----------------
function MetronomeRack({ engine, started, onStart, prefs, update }: RackChildProps) {
  const metro = useRef<Metronome>(null as unknown as Metronome);
  if (!metro.current) metro.current = new Metronome();
  const [on, setOn] = useState(false);
  const [beat, setBeat] = useState(-1);
  const taps = useRef<number[]>([]);

  metro.current.bpm = prefs.bpm;
  metro.current.beats = prefs.beats;
  useEffect(() => metro.current.setVolume((prefs.vol / 100) ** 2), [prefs.vol]);

  // áudio pausado: o metrônomo para junto
  useEffect(() => {
    if (!started && on) {
      metro.current.stop();
      setOn(false);
    }
  }, [started, on]);
  useEffect(() => () => metro.current.stop(), []);

  useEffect(() => {
    if (!on) {
      setBeat(-1);
      return;
    }
    let raf = 0;
    const loop = () => {
      setBeat(metro.current.currentBeat());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [on]);

  const toggle = async () => {
    if (on) {
      metro.current.stop();
      setOn(false);
      return;
    }
    if (!started) await onStart();
    const ctx = engine.context;
    if (!ctx) return;
    metro.current.start(ctx);
    setOn(true);
  };
  const setBpm = (v: number) => update({ bpm: Math.max(30, Math.min(260, Math.round(v))) });
  const tap = () => {
    const now = performance.now();
    const t = [...taps.current.filter((x) => now - x < 2500), now].slice(-6);
    taps.current = t;
    if (t.length >= 2) setBpm((60000 * (t.length - 1)) / (t[t.length - 1] - t[0]));
  };

  return (
    <RackFrame name="METRÔNOMO" on={on}>
      <button className={`rack-power${on ? ' on' : ''}`} onClick={() => void toggle()} aria-pressed={on}>
        {on ? 'ON' : 'OFF'}
      </button>
      <div className="metro-screen">
        <button className="mini" onClick={() => setBpm(prefs.bpm - 1)} aria-label="Menos 1 BPM">
          −
        </button>
        <div className="metro-bpm">
          <strong>{prefs.bpm}</strong>
          <small>BPM</small>
        </div>
        <button className="mini" onClick={() => setBpm(prefs.bpm + 1)} aria-label="Mais 1 BPM">
          +
        </button>
      </div>
      <input
        className="metro-slider"
        type="range"
        min={30}
        max={260}
        value={prefs.bpm}
        onChange={(e) => setBpm(Number(e.target.value))}
        aria-label="Andamento (BPM)"
      />
      <div className="metro-beats" aria-label="Batidas do compasso">
        {Array.from({ length: prefs.beats }, (_, i) => (
          <i key={i} className={`${i === 0 ? 'accent' : ''}${i === beat ? ' lit' : ''}`} />
        ))}
      </div>
      <div className="rack-controls">
        <label className="rack-field">
          <small>COMPASSO</small>
          <select value={prefs.beats} onChange={(e) => update({ beats: Number(e.target.value) })} aria-label="Batidas por compasso">
            {[1, 2, 3, 4, 5, 6, 7].map((b) => (
              <option key={b} value={b}>
                {b}/4
              </option>
            ))}
          </select>
        </label>
        <button className="rack-toggle" onClick={tap} title="Toque no ritmo para medir o andamento">
          TAP
        </button>
        <Knob value={prefs.vol} min={0} max={100} label="VOL" display={`${prefs.vol}`} size={38} onChange={(v) => update({ vol: v })} />
      </div>
    </RackFrame>
  );
}
