// Motor de áudio: AudioContext a 44,1 kHz (a taxa da engine), AudioWorklet com o núcleo DSP, entrada ao vivo
// (interface de áudio/microfone) ou um loop de teste, volume geral e medidores.
import { rawCatalog, type CoreInfo } from '../catalog/catalog';
import type { Preset } from '../presets/presets';
import { deleteStoredIr, loadStoredIrs, saveStoredIr } from './irStore';

export const SAMPLE_RATE = 44100;

export type InputSource = { kind: 'live'; deviceId?: string } | { kind: 'test' } | { kind: 'file'; file: File };

export interface Meter {
  inPeak: number;
  outPeak: number;
  faults: number;
  /** o limitador de saída agiu nos últimos ~40 ms */
  limiting: boolean;
}

type Listener<T> = (v: T) => void;

/** Latência estimada, em ms, por etapa. `input` é null quando a entrada não é ao vivo ou o navegador não informa. */
export interface Latency {
  input: number | null;
  /** processamento do navegador até o sistema de áudio (inclui o bloco do worklet) */
  base: number;
  output: number;
  total: number;
  live: boolean;
  /** taxa em que a placa trabalha (saída), quando dá para saber; diferente de 44,1 kHz = o navegador reamostra */
  deviceRate: number | null;
  /** taxa da entrada ao vivo, quando o navegador informa */
  inputRate: number | null;
}

const LOW_LATENCY_KEY = 'pedaleira-lab.latencia-minima';

/** Limites para tocar guitarra: até 10 ms não se percebe; até 20 ms dá para tocar; acima disso atrapalha. */
export const LATENCY_OK_MS = 10;
export const LATENCY_MAX_MS = 20;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private master: GainNode | null = null;
  private muteGain: GainNode | null = null;
  /** Lê a entrada antes dos efeitos (afinador). */
  analyser: AnalyserNode | null = null;
  private source: AudioNode | null = null;
  private stream: MediaStream | null = null;
  private irCache = new Map<string, Float32Array>();
  /** IRs do usuário guardados no navegador; carregados uma vez, antes do primeiro uso. */
  private userIrs = new Set<string>();
  readonly irsLoaded: Promise<void> = loadStoredIrs().then((m) =>
    m.forEach((v, k) => {
      this.irCache.set(k, v);
      this.userIrs.add(k);
    }),
  );
  private lastPreset: Preset | null = null;
  /** taxa da saída da placa, medida ao ligar o áudio */
  private deviceRate: number | null = null;
  /** pede ao navegador o menor buffer possível (latencyHint 0) em vez do padrão interativo */
  lowLatency: boolean = (() => {
    try {
      return localStorage.getItem(LOW_LATENCY_KEY) === '1';
    } catch {
      return false;
    }
  })();

  info: CoreInfo | null = null;
  onReady: Listener<CoreInfo> = () => {};
  onMeter: Listener<Meter> = () => {};
  onApplied: Listener<{ ok: boolean; errors: string[] }> = () => {};
  onError: Listener<string> = () => {};

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** O contexto de áudio (null antes de ligar o áudio). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Latência de ida e volta (entrada + processamento + saída), com o que o navegador informa. */
  latency(): Latency | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const base = (ctx.baseLatency ?? 128 / SAMPLE_RATE) * 1000;
    const output = ((ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0) * 1000;
    const live = !!this.stream;
    let input: number | null = null;
    const track = this.stream?.getAudioTracks()[0];
    const set = track?.getSettings() as (MediaTrackSettings & { latency?: number }) | undefined;
    if (typeof set?.latency === 'number') input = set.latency * 1000;
    const inputRate = typeof set?.sampleRate === 'number' ? set.sampleRate : null;
    return { input, base, output, total: (input ?? 0) + base + output, live, deviceRate: this.deviceRate, inputRate };
  }

  /** Silencia a saída dos efeitos (afinador com mute); o metrônomo continua tocando. */
  setMute(on: boolean): void {
    if (this.muteGain && this.ctx) this.muteGain.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.01);
  }

  /** Cria o contexto e o worklet. Precisa ser chamado a partir de um clique (regra de autoplay do navegador). */
  async start(): Promise<void> {
    if (this.ctx) {
      await this.ctx.resume();
      return;
    }
    this.deviceRate = detectDeviceRate();
    const ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: this.lowLatency ? 0 : 'interactive' });
    const base = import.meta.env.BASE_URL;
    const [wasmBytes] = await Promise.all([
      fetch(`${base}pedal_core.wasm`).then((r) => {
        if (!r.ok) throw new Error('pedal_core.wasm não encontrado: rode wasm/build.sh');
        return r.arrayBuffer();
      }),
      ctx.audioWorklet.addModule(`${base}pedal-worklet.js`),
    ]);
    const node = new AudioWorkletNode(ctx, 'pedal-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'discrete',
      processorOptions: { wasmBytes, catalog: rawCatalog },
    });
    node.port.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'ready') {
        this.info = m.info as CoreInfo;
        this.onReady(this.info);
      } else if (m.type === 'meter') this.onMeter(m as Meter);
      else if (m.type === 'applied') this.onApplied(m);
      else if (m.type === 'error') this.onError(m.message);
    };
    const master = ctx.createGain();
    master.gain.value = 0.8;
    const muteGain = ctx.createGain();
    node.connect(master).connect(muteGain).connect(ctx.destination);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;

    this.ctx = ctx;
    this.node = node;
    this.master = master;
    this.muteGain = muteGain;
    this.analyser = analyser;
    await ctx.resume();
    if (this.lastPreset) await this.sendPreset(this.lastPreset);
  }

  /**
   * Liga/desliga a latência mínima. Com o áudio ligado, recria o contexto (o buffer só é escolhido na criação);
   * depois disso é preciso escolher a fonte de novo.
   */
  async setLowLatency(on: boolean): Promise<void> {
    this.lowLatency = on;
    try {
      if (on) localStorage.setItem(LOW_LATENCY_KEY, '1');
      else localStorage.removeItem(LOW_LATENCY_KEY);
    } catch {
      /* sem armazenamento: vale só nesta sessão */
    }
    if (!this.ctx) return;
    this.disconnectSource();
    const old = this.ctx;
    this.ctx = null;
    this.node = null;
    this.master = null;
    this.muteGain = null;
    this.analyser = null;
    await old.close();
    await this.start();
  }

  async stop(): Promise<void> {
    await this.ctx?.suspend();
  }

  async listInputs(): Promise<MediaDeviceInfo[]> {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput');
  }

  /** Troca a fonte de entrada. Ao vivo: desliga eco, ruído e ganho automáticos do navegador (estragam a guitarra). */
  async setSource(src: InputSource): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || !this.node) throw new Error('áudio não iniciado');
    this.disconnectSource();
    if (src.kind === 'live') {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: src.deviceId ? { exact: src.deviceId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: { ideal: 1 },
        },
      });
      this.stream = stream;
      this.source = ctx.createMediaStreamSource(stream);
    } else {
      const buffer = src.kind === 'test' ? testRiff(ctx) : await ctx.decodeAudioData(await src.file.arrayBuffer());
      const player = ctx.createBufferSource();
      player.buffer = buffer;
      player.loop = true;
      player.start();
      this.source = player;
    }
    this.source.connect(this.node);
    if (this.analyser) this.source.connect(this.analyser);
  }

  private disconnectSource(): void {
    if (this.source) {
      if (this.source instanceof AudioBufferSourceNode) this.source.stop();
      this.source.disconnect();
      this.source = null;
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  setMasterVolume(v: number): void {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  setBypass(on: boolean): void {
    this.node?.port.postMessage({ type: 'bypass', on });
  }

  setKnob(slot: number, param: number, value: number): void {
    this.node?.port.postMessage({ type: 'knob', slot, param, value });
  }

  enable(slot: number, on: boolean): void {
    this.node?.port.postMessage({ type: 'enable', slot, on });
  }

  /** Recria a cadeia inteira no núcleo (troca de preset, ou efeito incluído/removido/movido). */
  async sendPreset(p: Preset): Promise<void> {
    this.lastPreset = p;
    if (!this.node) return;
    await this.irsLoaded;
    const irs: Record<number, Float32Array> = {};
    for (let i = 0; i < p.slots.length; i++) {
      const name = p.slots[i].ir;
      if (name) {
        const samples = await this.getIr(name).catch(() => null);
        if (samples) irs[i] = samples;
      }
    }
    this.node.port.postMessage({ type: 'preset', preset: p, irs });
  }

  /** Lista os IRs conhecidos: o embutido e os carregados pelo usuário (guardados no navegador). */
  irNames(): string[] {
    return Array.from(new Set(['cookie-monster.wav', ...this.userIrs]));
  }

  /** IR carregado pelo usuário (pode ser esquecido), e não o embutido. */
  isUserIr(name: string): boolean {
    return this.userIrs.has(name);
  }

  /** Carrega um WAV de IR escolhido pelo usuário e guarda no navegador; devolve o nome com que ficou guardado. */
  async addIrFile(file: File): Promise<{ name: string; stored: boolean }> {
    await this.irsLoaded;
    const samples = await this.decodeMono(await file.arrayBuffer());
    this.irCache.set(file.name, samples);
    this.userIrs.add(file.name);
    const stored = await saveStoredIr(file.name, samples).then(
      () => true,
      () => false,
    );
    return { name: file.name, stored };
  }

  /** Apaga um IR do usuário deste navegador. */
  async forgetIr(name: string): Promise<void> {
    this.irCache.delete(name);
    this.userIrs.delete(name);
    await deleteStoredIr(name).catch(() => {});
  }

  private async getIr(name: string): Promise<Float32Array> {
    await this.irsLoaded;
    const hit = this.irCache.get(name);
    if (hit) return hit;
    const r = await fetch(`${import.meta.env.BASE_URL}irs/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`IR ${name} não encontrado`);
    const samples = await this.decodeMono(await r.arrayBuffer());
    this.irCache.set(name, samples);
    return samples;
  }

  /** Decodifica e reamostra para 44,1 kHz (o decodeAudioData converte para a taxa do contexto); mistura para mono. */
  private async decodeMono(bytes: ArrayBuffer): Promise<Float32Array> {
    const ctx = this.ctx ?? new OfflineAudioContext(1, 1, SAMPLE_RATE);
    const buf = await ctx.decodeAudioData(bytes);
    const out = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < out.length; i++) out[i] += ch[i] / buf.numberOfChannels;
    }
    return out;
  }
}

/** Taxa em que a placa de saída trabalha: um contexto sem taxa fixa abre na taxa do aparelho. */
function detectDeviceRate(): number | null {
  try {
    const probe = new AudioContext();
    const rate = probe.sampleRate;
    void probe.close();
    return rate;
  } catch {
    return null;
  }
}

/** Loop de teste sem guitarra: acorde de Mi dedilhado (cordas por Karplus-Strong), 4 s. */
function testRiff(ctx: BaseAudioContext): AudioBuffer {
  const n = 4 * SAMPLE_RATE;
  const buffer = ctx.createBuffer(1, n, SAMPLE_RATE);
  const y = buffer.getChannelData(0);
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296) * 2 - 1;
  const notes: [number, number][] = [
    [82.41, 0], [123.47, 0.04], [164.81, 0.08], [82.41, 2.0], [123.47, 2.03], [164.81, 2.06],
  ];
  for (const [f, t0] of notes) {
    const period = Math.round(SAMPLE_RATE / f);
    const line = Float32Array.from({ length: period }, rnd);
    for (let i = Math.round(t0 * SAMPLE_RATE), k = 0; i < n; i++, k++) {
      const j = k % period;
      y[i] += line[j] * 0.25;
      line[j] = 0.4985 * (line[j] + line[(j + 1) % period]);
    }
  }
  return buffer;
}
