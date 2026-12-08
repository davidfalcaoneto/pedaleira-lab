// MIDI de entrada para controladores de pé como a Chocolate Plus — principal: Bluetooth (BLE MIDI via Web Bluetooth).
//
// Bluetooth: o app conecta direto ao serviço BLE MIDI padrão do controlador (sem parear no Windows) e decodifica os
// pacotes BLE MIDI. Precisa de Chrome ou Edge; a conexão começa por um clique (o navegador mostra a lista de aparelhos).
// USB (Web MIDI) fica como alternativa.
//
//  - Program Change n -> preset n + 1 (+ deslocamento), em bancos de 4 (PC 0..3 = banco 1, 4..7 = banco 2...).
//  - CC e notas: ligados a ações por "aprender" (pise no botão e o app grava o que chegou).
//  - Botão momentâneo (manda 127 e depois 0) aciona só ao pisar; botão alternado (127, 0, 127...) a cada mensagem.

export type ActionId =
  | 'fs-1' | 'fs-2' | 'fs-3' | 'fs-4'
  | 'preset-next' | 'preset-prev' | 'bank-next' | 'bank-prev'
  | 'mode-toggle' | 'bypass'
  | 'exp-volume' | 'exp-wah';

export const ACTIONS: { id: ActionId; label: string; continuous?: boolean }[] = [
  { id: 'fs-1', label: 'Footswitch A' },
  { id: 'fs-2', label: 'Footswitch B' },
  { id: 'fs-3', label: 'Footswitch C' },
  { id: 'fs-4', label: 'Footswitch D' },
  { id: 'bank-prev', label: 'Banco anterior' },
  { id: 'bank-next', label: 'Próximo banco' },
  { id: 'preset-prev', label: 'Preset anterior' },
  { id: 'preset-next', label: 'Próximo preset' },
  { id: 'mode-toggle', label: 'Alternar PRESET / STOMP' },
  { id: 'bypass', label: 'Bypass geral' },
  { id: 'exp-volume', label: 'Expressão: volume', continuous: true },
  { id: 'exp-wah', label: 'Expressão: pedal do WAH', continuous: true },
];

export interface Binding {
  action: ActionId;
  kind: 'cc' | 'note';
  number: number;
  /** 1..16 */
  channel: number;
  /** press: só valor >= 64 (botão momentâneo); any: toda mensagem (botão alternado); value: contínuo (expressão) */
  trigger: 'press' | 'any' | 'value';
}

export type Transport = 'bluetooth' | 'usb';

export interface MidiSettings {
  enabled: boolean;
  transport: Transport;
  /** USB: id da entrada, ou '' para todas */
  inputId: string;
  /** 0 = qualquer canal (omni), 1..16 */
  channel: number;
  programChange: boolean;
  /** PC recebido + offset = índice do preset (0 = PC 0 carrega o preset 01) */
  pcOffset: number;
  bindings: Binding[];
}

export const DEFAULT_SETTINGS: MidiSettings = {
  enabled: true,
  transport: 'bluetooth',
  inputId: '',
  channel: 0,
  programChange: true,
  pcOffset: 0,
  bindings: [],
};

const KEY = 'pedaleira-lab.midi.v1';

export function loadMidiSettings(): MidiSettings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<MidiSettings>) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveMidiSettings(s: MidiSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}

export interface MidiEvent {
  kind: 'pc' | 'cc' | 'note';
  channel: number;
  number: number;
  value: number;
  input: string;
}

export function describeEvent(e: MidiEvent): string {
  if (e.kind === 'pc') return `PC ${e.number} · canal ${e.channel}`;
  if (e.kind === 'cc') return `CC ${e.number} = ${e.value} · canal ${e.channel}`;
  return `Nota ${e.number} vel ${e.value} · canal ${e.channel}`;
}

export function describeBinding(b: Binding): string {
  const how = b.trigger === 'press' ? 'ao pisar' : b.trigger === 'any' ? 'cada mensagem' : 'contínuo';
  return `${b.kind === 'cc' ? 'CC' : 'Nota'} ${b.number} · canal ${b.channel} · ${how}`;
}

type Handler = (e: MidiEvent) => void;
type StatusHandler = (s: string) => void;

/** Decodifica uma mensagem MIDI de canal (status + dados) num MidiEvent; ignora o que o app não usa. */
function toEvent(status: number, d1: number, d2: number, input: string): MidiEvent | null {
  const type = status & 0xf0;
  const channel = (status & 0x0f) + 1;
  if (type === 0xc0) return { kind: 'pc', channel, number: d1, value: 0, input };
  if (type === 0xb0) return { kind: 'cc', channel, number: d1, value: d2, input };
  if (type === 0x90 && d2 > 0) return { kind: 'note', channel, number: d1, value: d2, input };
  return null;
}

/** Quantos bytes de dados seguem um status de canal. */
function dataLength(status: number): number {
  const t = status & 0xf0;
  return t === 0xc0 || t === 0xd0 ? 1 : 2;
}

/** Decodificador de pacotes BLE MIDI (especificação "MIDI over Bluetooth Low Energy" 1.0):
 *  [cabeçalho][timestamp][status][dados]...[timestamp][status][dados]..., com running status (status omitido,
 *  com ou sem timestamp antes) e SysEx possivelmente dividido entre pacotes. Guarda o running status entre pacotes. */
export class BleMidiParser {
  private running = 0;
  private inSysex = false;

  parse(bytes: Uint8Array, emit: (status: number, d1: number, d2: number) => void): void {
    if (bytes.length < 2 || !(bytes[0] & 0x80)) return; // sem cabeçalho válido
    let i = 1;
    while (i < bytes.length) {
      let b = bytes[i];

      if (this.inSysex) {
        // dentro de SysEx: pula até o F7 (que vem precedido de um timestamp)
        if (b & 0x80 && i + 1 < bytes.length && bytes[i + 1] === 0xf7) {
          this.inSysex = false;
          i += 2;
        } else i++;
        continue;
      }

      if (b & 0x80) {
        // byte de timestamp; o próximo é status (bit 7) ou dado (running status)
        i++;
        if (i >= bytes.length) break;
        b = bytes[i];
        if (b & 0x80) {
          if (b === 0xf0) {
            this.inSysex = true;
            i++;
            continue;
          }
          if (b >= 0xf8) {
            i++; // tempo real (clock, start, stop): sem dados, não mexe no running status
            continue;
          }
          if (b >= 0xf0) {
            this.running = 0; // mensagens de sistema comuns: descartadas, cancelam o running status
            i++;
            while (i < bytes.length && !(bytes[i] & 0x80)) i++;
            continue;
          }
          this.running = b;
          i++;
        }
      }

      if (!this.running) {
        i++; // dado sem status conhecido: descarta
        continue;
      }
      const n = dataLength(this.running);
      if (i + n > bytes.length) break;
      const d1 = bytes[i];
      const d2 = n === 2 ? bytes[i + 1] : 0;
      if (d1 & 0x80 || d2 & 0x80) {
        i++; // pacote malformado
        continue;
      }
      emit(this.running, d1, d2);
      i += n;
    }
  }
}

/** Serviço e característica BLE MIDI padrão. */
export const BLE_MIDI_SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
export const BLE_MIDI_CHARACTERISTIC = '7772e5db-3868-4112-a1a9-f2669d106bf3';

/** Controlador BLE MIDI via Web Bluetooth: conecta, recebe notificações, reconecta sozinho se a conexão cair. */
export class BleMidiInput {
  private device: BluetoothDevice | null = null;
  private characteristic: BluetoothRemoteGATTCharacteristic | null = null;
  private parser = new BleMidiParser();
  private handler: Handler = () => {};
  private wantConnected = false;
  private retryTimer = 0;
  onStatus: StatusHandler = () => {};

  get supported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.bluetooth;
  }

  get deviceName(): string | null {
    return this.device ? this.device.name ?? 'Controlador Bluetooth' : null;
  }

  get connected(): boolean {
    return !!this.device?.gatt?.connected && !!this.characteristic;
  }

  listen(handler: Handler): void {
    this.handler = handler;
  }

  /** Abre a lista de aparelhos do navegador (precisa vir de um clique) e conecta ao escolhido. */
  async choose(): Promise<void> {
    if (!this.supported) throw new Error('este navegador não tem Web Bluetooth (use Chrome ou Edge)');
    if (!(await navigator.bluetooth!.getAvailability())) throw new Error('Bluetooth desligado ou ausente neste computador');
    const device = await navigator.bluetooth!.requestDevice({ filters: [{ services: [BLE_MIDI_SERVICE] }] });
    await this.use(device);
  }

  /** Tenta reconectar sem diálogo a um aparelho já autorizado antes (só onde o navegador oferece getDevices). */
  async reconnectKnown(): Promise<boolean> {
    if (!this.supported || !navigator.bluetooth!.getDevices) return false;
    try {
      const known = await navigator.bluetooth!.getDevices();
      if (!known.length) return false;
      await this.use(known[0]);
      return true;
    } catch {
      return false;
    }
  }

  disconnect(): void {
    this.wantConnected = false;
    clearTimeout(this.retryTimer);
    this.device?.gatt?.disconnect();
    this.characteristic = null;
    this.onStatus('desconectado');
  }

  private async use(device: BluetoothDevice): Promise<void> {
    if (this.device && this.device !== device) this.disconnect();
    if (this.device !== device) {
      device.addEventListener('gattserverdisconnected', () => this.onDropped());
    }
    this.device = device;
    this.wantConnected = true;
    await this.connect();
  }

  private async connect(): Promise<void> {
    const dev = this.device;
    if (!dev?.gatt) throw new Error('aparelho sem GATT');
    this.onStatus(`conectando a ${this.deviceName}…`);
    const server = await dev.gatt.connect();
    const service = await server.getPrimaryService(BLE_MIDI_SERVICE);
    const ch = await service.getCharacteristic(BLE_MIDI_CHARACTERISTIC);
    ch.addEventListener('characteristicvaluechanged', () => {
      const v = ch.value;
      if (!v) return;
      const name = this.deviceName ?? 'Bluetooth';
      this.parser.parse(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), (s, d1, d2) => {
        const e = toEvent(s, d1, d2, name);
        if (e) this.handler(e);
      });
    });
    await ch.startNotifications();
    // Alguns aparelhos só começam a mandar depois de uma leitura da característica (a especificação prevê leitura vazia).
    await ch.readValue().catch(() => undefined);
    this.characteristic = ch;
    this.onStatus(`conectado: ${this.deviceName} (Bluetooth)`);
  }

  private onDropped(): void {
    this.characteristic = null;
    if (!this.wantConnected) return;
    this.onStatus(`${this.deviceName} caiu; tentando reconectar…`);
    const retry = (delay: number) => {
      this.retryTimer = window.setTimeout(async () => {
        if (!this.wantConnected) return;
        try {
          await this.connect();
        } catch {
          retry(Math.min(delay * 2, 10000));
        }
      }, delay);
    };
    retry(500);
  }
}

/** Alternativa por cabo: Web MIDI (USB, ou Bluetooth já pareado no sistema, quando o sistema expõe como MIDI). */
export class UsbMidiInput {
  private access: MIDIAccess | null = null;
  private handler: Handler = () => {};
  private inputId = '';
  onDevicesChanged: (inputs: { id: string; name: string }[]) => void = () => {};

  get supported(): boolean {
    return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  }

  async open(): Promise<void> {
    if (this.access) return;
    if (!this.supported) throw new Error('este navegador não tem Web MIDI (use Chrome ou Edge)');
    this.access = await navigator.requestMIDIAccess({ sysex: false });
    this.access.onstatechange = () => {
      this.attach();
      this.onDevicesChanged(this.inputs());
    };
    this.attach();
    this.onDevicesChanged(this.inputs());
  }

  close(): void {
    this.inputId = '__none__';
    this.attach();
  }

  inputs(): { id: string; name: string }[] {
    if (!this.access) return [];
    return Array.from(this.access.inputs.values()).map((i) => ({ id: i.id, name: i.name ?? 'Entrada MIDI' }));
  }

  listen(inputId: string, handler: Handler): void {
    this.inputId = inputId;
    this.handler = handler;
    this.attach();
  }

  private attach(): void {
    if (!this.access) return;
    for (const input of this.access.inputs.values()) {
      const active = this.inputId !== '__none__' && (!this.inputId || input.id === this.inputId);
      input.onmidimessage = active
        ? (m) => {
            const d = m.data;
            if (!d || d.length < 2) return;
            const e = toEvent(d[0], d[1], d.length > 2 ? d[2] : 0, input.name ?? '');
            if (e) this.handler(e);
          }
        : null;
    }
  }
}

/** Encontra as ações disparadas por um evento, conforme as ligações. Devolve [ação, valor 0..1]. */
export function matchBindings(e: MidiEvent, s: MidiSettings): [ActionId, number][] {
  if (e.kind === 'pc') return [];
  const out: [ActionId, number][] = [];
  for (const b of s.bindings) {
    if (b.kind !== e.kind || b.number !== e.number || b.channel !== e.channel) continue;
    if (b.trigger === 'value') out.push([b.action, e.value / 127]);
    else if (b.trigger === 'any' || e.value >= 64) out.push([b.action, 1]);
  }
  return out;
}

/** Aprender: junta as mensagens de um pisão (até 400 ms) e decide o tipo de gatilho. */
export function learnFrom(events: MidiEvent[], action: ActionId): Binding | null {
  const first = events.find((e) => e.kind !== 'pc');
  if (!first || first.kind === 'pc') return null;
  const same = events.filter((e) => e.kind === first.kind && e.number === first.number && e.channel === first.channel);
  const continuous = ACTIONS.find((a) => a.id === action)?.continuous;
  let trigger: Binding['trigger'];
  if (continuous) trigger = 'value';
  else if (first.kind === 'note') trigger = 'press';
  else {
    const hi = same.some((e) => e.value >= 64);
    const lo = same.some((e) => e.value < 64);
    trigger = hi && lo ? 'press' : 'any'; // 127 seguido de 0 = momentâneo; uma mensagem só = alternado
  }
  return { action, kind: first.kind, number: first.number, channel: first.channel, trigger };
}
