// Metrônomo: cliques agendados no relógio do AudioContext (agendamento à frente, sem depender do timer da página),
// direto na saída — não passa pelos efeitos nem pelo mute do afinador. Código próprio.

const LOOKAHEAD_S = 0.12;
const TICK_MS = 25;

export class Metronome {
  bpm = 100;
  beats = 4;
  volume = 0.6;
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private timer = 0;
  private next = 0;
  private beat = 0;
  /** tempos já agendados (para acender o LED da batida certa) */
  private queue: { time: number; beat: number }[] = [];

  get running(): boolean {
    return this.timer !== 0;
  }

  start(ctx: AudioContext): void {
    this.stop();
    if (this.ctx !== ctx) {
      this.ctx = ctx;
      this.gain = ctx.createGain();
      this.gain.connect(ctx.destination);
    }
    this.gain!.gain.value = this.volume;
    this.beat = 0;
    this.next = ctx.currentTime + 0.06;
    this.queue = [];
    this.timer = window.setInterval(() => this.schedule(), TICK_MS);
    this.schedule();
  }

  stop(): void {
    if (this.timer) window.clearInterval(this.timer);
    this.timer = 0;
    this.queue = [];
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.gain && this.ctx) this.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.01);
  }

  /** Batida que está soando agora (0 = primeira do compasso), ou −1 parado. */
  currentBeat(): number {
    if (!this.ctx || !this.running) return -1;
    const now = this.ctx.currentTime;
    let cur = -1;
    for (const q of this.queue) if (q.time <= now) cur = q.beat;
    this.queue = this.queue.filter((q, i, a) => q.time > now || a[i + 1]?.time > now);
    return cur;
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.gain) return;
    while (this.next < ctx.currentTime + LOOKAHEAD_S) {
      if (this.beat >= this.beats) this.beat = 0;
      this.click(this.next, this.beat === 0);
      this.queue.push({ time: this.next, beat: this.beat });
      this.next += 60 / this.bpm;
      this.beat = (this.beat + 1) % this.beats;
    }
  }

  private click(t: number, accent: boolean): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.frequency.value = accent ? 1760 : 1100;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(accent ? 1 : 0.7, t + 0.002);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    osc.connect(env).connect(this.gain!);
    osc.start(t);
    osc.stop(t + 0.06);
  }
}
