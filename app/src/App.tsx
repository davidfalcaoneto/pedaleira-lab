// Pedaleira Lab — painel de pedaleira de chão: tela grande (cadeia + página do bloco), VOL,
// banco/modo/bypass e 4 footswitches A–D com bancos de 4 presets, controláveis por MIDI Bluetooth (Chocolate Plus).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioEngine, LATENCY_MAX_MS, LATENCY_OK_MS, SAMPLE_RATE, type Latency, type Meter } from './audio/engine';
import { EMPTY, chainProblem, clampKnob, colorOf, effectOf, type CoreInfo } from './catalog/catalog';
import {
  ACTIONS,
  BleMidiInput,
  UsbMidiInput,
  describeEvent,
  learnFrom,
  loadMidiSettings,
  matchBindings,
  saveMidiSettings,
  type ActionId,
  type MidiEvent,
  type MidiSettings,
} from './midi/midi';
import {
  downloadPreset,
  factoryPresets,
  loadUserPresets,
  newPresetId,
  newSlot,
  readPresetFile,
  saveUserPresets,
  type Preset,
} from './presets/presets';
import { BANK_SIZE, assign, loadLayout, posLabel, resolveLayout, saveLayout, type Layout } from './presets/layout';
import { convertPrst } from './prst/convert';
import { loadNames, loadNamesOn, parseNamesFile, saveNames, saveNamesOn, similarName, type NameMap } from './prst/names';
import { parsePrst } from './prst/prst';
import { ChainView } from './ui/ChainView';
import { EffectPicker } from './ui/EffectPicker';
import { FootswitchRow, type FootswitchInfo } from './ui/FootswitchRow';
import { ImportPanel, type ImportReportItem } from './ui/ImportPanel';
import { Knob } from './ui/Knob';
import { MidiPanel } from './ui/MidiPanel';
import { ParamPanel } from './ui/ParamPanel';
import { Racks } from './ui/Racks';
import { SaveDialog, type Occupant } from './ui/SaveDialog';

const MAX_SLOTS = 9;
const IR_TYPE = 3;
const WAH_TYPE = 67;
const AMP_CATEGORY = 7;
type SourceKind = 'test' | 'live' | 'file';
type FsMode = 'preset' | 'stomp';
type Theme = '' | 'light' | 'dark';
const THEMES: [Theme, string, string][] = [
  ['', 'automático', '◐'],
  ['light', 'claro', '☀'],
  ['dark', 'escuro', '☾'],
];
const THEME_KEY = 'pedaleira-lab.tema';

const clone = (p: Preset): Preset => JSON.parse(JSON.stringify(p));
const pad2 = (n: number) => String(n).padStart(2, '0');

/** Cor que representa um preset no footswitch: a do primeiro amp, senão a do primeiro bloco. */
function presetColor(p: Preset | undefined): string {
  if (!p || !p.slots.length) return '#5d6876';
  const amp = p.slots.find((s) => effectOf(s.type)?.category === AMP_CATEGORY);
  return colorOf((amp ?? p.slots[0]).type);
}

/**
 * Blocos de cada footswitch (A–D) no modo STOMP. Manual: o `fs` de cada bloco (vários blocos podem dividir um
 * footswitch). Automático: os 4 primeiros blocos que não são amp nem gabinete, um por footswitch.
 */
function stompMap(p: Preset): number[][] {
  const out: number[][] = Array.from({ length: BANK_SIZE }, () => []);
  if (p.manualStomps) {
    p.slots.forEach((s, i) => {
      if (typeof s.fs === 'number' && out[s.fs]) out[s.fs].push(i);
    });
    return out;
  }
  let k = 0;
  p.slots.forEach((s, i) => {
    const fx = effectOf(s.type);
    if (fx && fx.category !== AMP_CATEGORY && s.type !== IR_TYPE && k < BANK_SIZE) out[k++].push(i);
  });
  return out;
}

const FACTORY_IDS = new Set(factoryPresets.map((f) => f.id));
const isFactoryId = (id: string | undefined) => !!id && FACTORY_IDS.has(id);

/**
 * Lista completa: os de fábrica (no lugar deles, já com a sua versão quando você salvou por cima) e depois os seus.
 * A versão editada de um preset de fábrica fica guardada com o mesmo ID dele, por isso não muda de posição.
 */
function buildPresetList(users: Preset[]): Preset[] {
  const edited = new Map(users.filter((u) => isFactoryId(u.id)).map((u) => [u.id, u]));
  return [...factoryPresets.map((f) => edited.get(f.id) ?? f), ...users.filter((u) => !isFactoryId(u.id))];
}

export default function App() {
  const engine = useRef<AudioEngine>(null as unknown as AudioEngine);
  if (!engine.current) engine.current = new AudioEngine();
  const ble = useRef<BleMidiInput>(null as unknown as BleMidiInput);
  if (!ble.current) ble.current = new BleMidiInput();
  const usb = useRef<UsbMidiInput>(null as unknown as UsbMidiInput);
  if (!usb.current) usb.current = new UsbMidiInput();

  const [started, setStarted] = useState(false);
  const [info, setInfo] = useState<CoreInfo | null>(null);
  const [meter, setMeter] = useState<Meter>({ inPeak: 0, outPeak: 0, faults: 0, limiting: false });
  const [message, setMessage] = useState<string | null>(null);

  // ---------- presets e bancos ----------
  const [userPresets, setUserPresets] = useState<Preset[]>(loadUserPresets);
  const presetList = useMemo(() => buildPresetList(userPresets), [userPresets]);
  const [presetIndex, setPresetIndex] = useState(0);
  const [preset, setPreset] = useState<Preset>(() => clone(factoryPresets[0] ?? { name: 'Vazio', slots: [] }));
  const [dirty, setDirty] = useState(false);
  const [bankView, setBankView] = useState(0);
  const [fsMode, setFsMode] = useState<FsMode>('preset');
  // posição (banco × 4 + footswitch) → preset
  const [savedLayout, setSavedLayout] = useState<Layout | null>(loadLayout);
  const layout = useMemo(() => resolveLayout(savedLayout, presetList), [savedLayout, presetList]);
  const indexById = useMemo(() => new Map(presetList.map((p, i) => [p.id, i])), [presetList]);
  /** Índice na lista do preset na posição `pos`, ou -1 se vazia. */
  const presetAt = useCallback((pos: number) => indexById.get(layout[pos] ?? '') ?? -1, [indexById, layout]);
  const bankCount = layout.length / BANK_SIZE;
  const bank = Math.min(bankView, bankCount - 1);

  // ---------- pedal ----------
  const [slot, setSlot] = useState(0);
  const [volume, setVolume] = useState(80);
  const [bypass, setBypass] = useState(false);

  // ---------- entrada de áudio ----------
  const [sourceKind, setSourceKind] = useState<SourceKind>('test');
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [inputId, setInputId] = useState<string>('');
  const [picker, setPicker] = useState<{ mode: 'add' | 'replace'; slot: number } | null>(null);
  const [irNames, setIrNames] = useState<string[]>(() => engine.current.irNames());
  // IRs guardados no navegador aparecem na lista assim que terminam de carregar
  useEffect(() => {
    void engine.current.irsLoaded.then(() => setIrNames(engine.current.irNames()));
  }, []);

  // Latência: o navegador pode mudar a saída (fone Bluetooth, outra placa); atualiza a cada segundo
  const [latency, setLatency] = useState<Latency | null>(null);
  useEffect(() => {
    if (!started) return;
    const read = () => setLatency(engine.current.latency());
    read();
    const id = window.setInterval(read, 1000);
    return () => window.clearInterval(id);
  }, [started, sourceKind, inputId]);

  // ---------- importação e nomes similares ----------
  const [showImport, setShowImport] = useState(false);
  const [showSave, setShowSave] = useState(false);
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme as Theme) || '');
  const themeInfo = THEMES.find(([k]) => k === theme) ?? THEMES[0];
  const cycleTheme = () => {
    const next = THEMES[(THEMES.findIndex(([k]) => k === theme) + 1) % THEMES.length][0];
    setTheme(next);
    if (next) document.documentElement.dataset.theme = next;
    else delete document.documentElement.dataset.theme;
    try {
      if (next) localStorage.setItem(THEME_KEY, next);
      else localStorage.removeItem(THEME_KEY);
    } catch {
      /* sem armazenamento: vale só nesta sessão */
    }
  };
  const [importReport, setImportReport] = useState<ImportReportItem[] | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [names, setNames] = useState<NameMap>(loadNames);
  const [namesOn, setNamesOn] = useState<boolean>(loadNamesOn);

  const [midi, setMidi] = useState<MidiSettings>(loadMidiSettings);
  const [showMidi, setShowMidi] = useState(false);
  const [midiStatus, setMidiStatus] = useState('Bluetooth: não conectado');
  const [bleConnected, setBleConnected] = useState(false);
  const [usbInputs, setUsbInputs] = useState<{ id: string; name: string }[]>([]);
  const [midiLog, setMidiLog] = useState<MidiEvent[]>([]);
  const [learning, setLearning] = useState<ActionId | null>(null);
  const learnBuffer = useRef<{ events: MidiEvent[]; timer: number } | null>(null);
  const midiHandler = useRef<(e: MidiEvent) => void>(() => {});

  // Eventos do motor
  useEffect(() => {
    const e = engine.current;
    e.onReady = setInfo;
    e.onMeter = setMeter;
    e.onApplied = (r) => setMessage(r.ok ? null : `Preset aplicado com avisos: ${r.errors.join('; ')}`);
    e.onError = (m) => setMessage(`Erro no áudio: ${m}`);
  }, []);

  const isUser = presetIndex >= factoryPresets.length;
  /** o preset atual é de fábrica e tem uma versão sua salva por cima */
  const factoryEdited = !isUser && userPresets.some((u) => u.id === preset.id);
  /** Grava os presets do usuário e avisa se o navegador recusar (cheio ou bloqueado). */
  const persistUsers = (list: Preset[]) => {
    if (!saveUserPresets(list))
      setMessage('O navegador não deixou gravar os presets (armazenamento cheio ou bloqueado): eles valem só até fechar a página.');
  };
  const curPos = layout.indexOf(presetList[presetIndex]?.id ?? null);

  // O banco mostrado acompanha o preset atual (ao carregar, importar ou mudar de lugar)
  useEffect(() => {
    if (curPos >= 0) setBankView(Math.floor(curPos / BANK_SIZE));
  }, [curPos, presetIndex]);

  const updateLayout = (l: Layout | null) => {
    setSavedLayout(l);
    saveLayout(l);
  };
  /** Põe o preset atual na posição `pos` (troca de lugar com quem estiver lá). */
  const placePreset = (pos: number) => {
    const id = presetList[presetIndex]?.id;
    if (id) updateLayout(assign(layout, id, pos));
  };

  // ---------- mudanças no preset ----------
  /** Mudança de estrutura (blocos incluídos/removidos/movidos/trocados, IR): recria a cadeia no núcleo. */
  const commitStructural = useCallback((p: Preset) => {
    setPreset(p);
    setDirty(true);
    void engine.current.sendPreset(p);
  }, []);

  const loadPreset = useCallback(
    (i: number) => {
      const p = presetList[i];
      if (!p) return;
      const c = clone(p);
      setPresetIndex(i);
      setPreset(c);
      setDirty(false);
      setSlot(0);
      void engine.current.sendPreset(c);
    },
    [presetList],
  );

  // Envia o preset inicial (o motor guarda e aplica quando o áudio começar)
  useEffect(() => {
    void engine.current.sendPreset(preset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setKnob = useCallback(
    (s: number, k: number, v: number) => {
      const def = effectOf(preset.slots[s]?.type ?? EMPTY)?.params[k];
      if (!def) return;
      const val = clampKnob(def, v);
      if (preset.slots[s].knobs[k] === val) return;
      const n = clone(preset);
      n.slots[s].knobs[k] = val;
      engine.current.setKnob(s, k, val);
      setPreset(n);
      setDirty(true);
    },
    [preset],
  );

  const toggleSlot = useCallback(
    (s: number) => {
      if (!preset.slots[s]) return;
      const n = clone(preset);
      n.slots[s].on = !n.slots[s].on;
      engine.current.enable(s, n.slots[s].on);
      setPreset(n);
      setDirty(true);
    },
    [preset],
  );

  const problemFor = useCallback(
    (type: number, replacing: number | null) => {
      const types = preset.slots.map((s) => s.type);
      if (replacing === null) types.push(type);
      else types[replacing] = type;
      return chainProblem(types, info);
    },
    [preset, info],
  );

  const moveSlot = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= preset.slots.length) return;
    const n = clone(preset);
    [n.slots[i], n.slots[j]] = [n.slots[j], n.slots[i]];
    setSlot(j);
    commitStructural(n);
  };
  const removeSlot = (i: number) => {
    const n = clone(preset);
    n.slots.splice(i, 1);
    setSlot(Math.max(0, Math.min(i, n.slots.length - 1)));
    commitStructural(n);
  };
  const pickEffect = (type: number) => {
    if (!picker) return;
    const n = clone(preset);
    const s = newSlot(type);
    if (type === IR_TYPE) s.ir = irNames[0];
    if (picker.mode === 'add') {
      n.slots.push(s);
      setSlot(n.slots.length - 1);
    } else {
      const old = n.slots[picker.slot];
      // escolher o mesmo efeito não perde os ajustes
      if (old?.type === type) {
        setPicker(null);
        return;
      }
      if (old && typeof old.fs === 'number') s.fs = old.fs;
      n.slots[picker.slot] = s;
    }
    setPicker(null);
    commitStructural(n);
  };
  const setIr = (name: string) => {
    const n = clone(preset);
    if (name) n.slots[slot].ir = name;
    else delete n.slots[slot].ir;
    commitStructural(n);
  };
  const addIrFile = async (file: File) => {
    try {
      const { name, stored } = await engine.current.addIrFile(file);
      setIrNames(engine.current.irNames());
      if (!stored) setMessage(`O IR "${name}" vale só até fechar a página: o navegador não deixou guardar.`);
      const n = clone(preset);
      n.slots[slot].ir = name;
      commitStructural(n);
    } catch (err) {
      setMessage(`Não consegui ler o IR: ${String(err)}`);
    }
  };
  const forgetIr = async (name: string) => {
    if (!window.confirm(`Apagar o IR "${name}" deste navegador? Presets que usam esse IR passam a tocar sem gabinete até você carregá-lo de novo.`)) return;
    await engine.current.forgetIr(name);
    setIrNames(engine.current.irNames());
    void engine.current.sendPreset(preset);
  };

  // ---------- presets: salvar, importar, exportar ----------
  /** Grava o preset atual no mesmo lugar. Preset de fábrica: fica guardada a sua versão, no lugar dele. */
  const savePreset = () => {
    const c = clone(preset);
    const i = userPresets.findIndex((u) => u.id === c.id);
    const list = i >= 0 ? userPresets.map((u, k) => (k === i ? c : u)) : [...userPresets, c];
    setUserPresets(list);
    persistUsers(list);
    setDirty(false);
  };
  /** Volta o preset de fábrica atual ao original (apaga a versão editada). */
  const restoreFactory = () => {
    const orig = factoryPresets.find((f) => f.id === preset.id);
    if (!orig || !window.confirm(`Voltar "${orig.name}" ao original de fábrica? Suas alterações nele serão perdidas.`)) return;
    const list = userPresets.filter((u) => u.id !== orig.id);
    setUserPresets(list);
    persistUsers(list);
    const c = clone(orig);
    setPreset(c);
    setDirty(false);
    setSlot(0);
    void engine.current.sendPreset(c);
  };
  const saveAs = () => setShowSave(true);
  const occupantAt = (pos: number): Occupant | null => {
    const li = pos < layout.length ? presetAt(pos) : -1;
    return li >= 0 ? { name: presetList[li].name, factory: li < factoryPresets.length } : null;
  };
  /** Primeira posição vazia (ou o começo de um banco novo): sugestão do "Salvar como". */
  const firstFree = () => {
    const i = layout.indexOf(null);
    return i >= 0 ? i : layout.length;
  };
  /** Salva uma cópia do preset atual na posição `pos`. Preset do usuário lá é substituído; de fábrica vai para o fim. */
  const saveAt = (name: string, pos: number) => {
    const p = { ...clone(preset), id: newPresetId(), name };
    const occId = layout[pos] ?? null;
    const list = [...userPresets.filter((u) => u.id !== occId), p];
    const l: Layout = [...layout];
    while (l.length <= pos) l.push(null);
    l[pos] = p.id!;
    updateLayout(l);
    setUserPresets(list);
    persistUsers(list);
    setPresetIndex(buildPresetList(list).findIndex((x) => x.id === p.id));
    setPreset(p);
    setDirty(false);
    setShowSave(false);
  };
  const deletePreset = () => {
    if (!isUser || !window.confirm(`Apagar o preset "${preset.name}"?`)) return;
    const list = userPresets.filter((u) => u.id !== preset.id);
    // a posição fica vazia: os outros presets não andam
    updateLayout(layout.map((x) => (x === preset.id ? null : x)));
    setUserPresets(list);
    persistUsers(list);
    const first = clone(factoryPresets[0]);
    setPresetIndex(0);
    setPreset(first);
    setDirty(false);
    setSlot(0);
    void engine.current.sendPreset(first);
  };
  /** Importa .prst (GP-5/GP-50) e .json, em ordem de nome de arquivo; carrega o primeiro e mostra o relatório. */
  const importFiles = async (files: File[]) => {
    setShowImport(true);
    setImportBusy(true);
    const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const report: ImportReportItem[] = [];
    const added: Preset[] = [];
    for (const f of sorted) {
      const base = f.name.replace(/\.(prst|json)$/i, '');
      try {
        if (/\.prst$/i.test(f.name)) {
          const src = parsePrst(await f.arrayBuffer());
          const { preset: p, notes } = convertPrst(src, base, (t) => chainProblem(t, info));
          added.push({ ...p, id: newPresetId() });
          report.push({ file: f.name, name: p.name, device: src.device, notes });
        } else {
          const p = await readPresetFile(f);
          const problem = chainProblem(p.slots.map((s) => s.type), info);
          if (problem) throw new Error(problem);
          added.push({ ...p, id: newPresetId() });
          report.push({ file: f.name, name: p.name, device: 'JSON', notes: [] });
        }
      } catch (err) {
        report.push({ file: f.name, name: base, device: '?', notes: [], error: String(err instanceof Error ? err.message : err) });
      }
    }
    setImportReport(report);
    setImportBusy(false);
    if (!added.length) return;
    const list = [...userPresets, ...added];
    // fixa o mapa: os importados entram depois da última posição ocupada e ninguém muda de lugar
    const all = buildPresetList(list);
    updateLayout(resolveLayout(layout, all));
    setUserPresets(list);
    persistUsers(list);
    const first = clone(added[0]);
    setPresetIndex(all.findIndex((x) => x.id === first.id));
    setPreset(first);
    setDirty(false);
    setSlot(0);
    void engine.current.sendPreset(first);
  };

  const clearUserPresets = () => {
    if (!window.confirm(`Apagar os ${userPresets.length} presets do usuário guardados neste navegador?`)) return;
    setUserPresets([]);
    persistUsers([]);
    updateLayout(null);
    const first = clone(factoryPresets[0]);
    setPresetIndex(0);
    setPreset(first);
    setDirty(false);
    setSlot(0);
    void engine.current.sendPreset(first);
  };

  // ---------- nomes similares ----------
  const loadNamesFile = async (file: File) => {
    try {
      const map = { ...names, ...parseNamesFile(await file.text()) };
      setNames(map);
      saveNames(map);
      setNamesOn(true);
      saveNamesOn(true);
    } catch (err) {
      setMessage(`Arquivo de nomes: ${String(err instanceof Error ? err.message : err)}`);
    }
  };
  const nameOf = useCallback((i: number) => similarName(preset.slots[i], names, namesOn), [preset, names, namesOn]);

  // Arrastar .prst/.json para a janela importa
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => /\.(prst|json)$/i.test(f.name));
      if (!files.length) return;
      e.preventDefault();
      void importFiles(files);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  });

  // ---------- footswitches e bancos ----------
  const stomps = useMemo(() => stompMap(preset), [preset]);
  const fsOf = useCallback((i: number) => stomps.findIndex((l) => l.includes(i)), [stomps]);

  /** Liga/desliga juntos os blocos de um footswitch: se algum está ligado, desliga todos; senão liga todos. */
  const toggleSlots = useCallback(
    (list: number[]) => {
      const valid = list.filter((s) => preset.slots[s]);
      if (!valid.length) return;
      const on = !valid.some((s) => preset.slots[s].on);
      const n = clone(preset);
      for (const s of valid) {
        n.slots[s].on = on;
        engine.current.enable(s, on);
      }
      setPreset(n);
      setDirty(true);
    },
    [preset],
  );

  /** Atribui o bloco `s` a um footswitch (null = nenhum). O primeiro ajuste copia a atribuição automática atual. */
  const setStompFs = (s: number, fs: number | null) => {
    const n = clone(preset);
    if (!n.manualStomps) {
      stomps.forEach((list, k) => list.forEach((i) => (n.slots[i].fs = k)));
      n.manualStomps = true;
    }
    if (fs === null) delete n.slots[s].fs;
    else n.slots[s].fs = fs;
    setPreset(n);
    setDirty(true);
  };
  const autoStomps = () => {
    const n = clone(preset);
    delete n.manualStomps;
    n.slots.forEach((sl) => delete sl.fs);
    setPreset(n);
    setDirty(true);
  };

  const pressFootswitch = useCallback(
    (i: number) => {
      if (fsMode === 'preset') {
        const li = presetAt(bank * BANK_SIZE + i);
        if (li >= 0 && li !== presetIndex) loadPreset(li);
      } else toggleSlots(stomps[i]);
    },
    [fsMode, bank, presetAt, presetIndex, loadPreset, stomps, toggleSlots],
  );

  /** Próximo/anterior preset pela ordem das posições, pulando as vazias. */
  const stepPreset = useCallback(
    (d: 1 | -1) => {
      const n = layout.length;
      const from = curPos < 0 ? 0 : curPos;
      for (let k = 1; k <= n; k++) {
        const li = presetAt((((from + d * k) % n) + n) % n);
        if (li >= 0) {
          loadPreset(li);
          return;
        }
      }
    },
    [layout.length, presetAt, curPos, loadPreset],
  );

  const changeBank = useCallback(
    (d: number) => {
      setFsMode('preset');
      setBankView((b) => (b + d + bankCount) % bankCount);
    },
    [bankCount],
  );

  const footswitches: FootswitchInfo[] = Array.from({ length: BANK_SIZE }, (_, i) => {
    if (fsMode === 'preset') {
      const pos = bank * BANK_SIZE + i;
      const li = presetAt(pos);
      const p = li >= 0 ? presetList[li] : undefined;
      return {
        label: p ? p.name : '—',
        sub: pad2(pos + 1),
        color: presetColor(p),
        active: li >= 0 && li === presetIndex,
        disabled: !p,
      };
    }
    const list = stomps[i];
    const s = list[0];
    const sl = s !== undefined ? preset.slots[s] : undefined;
    const fx = sl ? effectOf(sl.type) : undefined;
    const similar = s !== undefined ? nameOf(s) : undefined;
    const more = list.length > 1 ? ` +${list.length - 1}` : '';
    return {
      label: (similar ?? (fx ? fx.short : '—')) + more,
      sub: fx ? `BLOCO ${list.map((x) => x + 1).join('+')}${similar ? ` · ≈ ${fx.short}` : ''}` : '',
      color: sl ? colorOf(sl.type) : '#5d6876',
      active: list.some((x) => preset.slots[x]?.on),
      disabled: !sl,
    };
  });

  const toggleBypass = useCallback(() => {
    setBypass((b) => {
      engine.current.setBypass(!b);
      return !b;
    });
  }, []);

  const changeVolume = useCallback((v: number) => {
    setVolume(v);
    engine.current.setMasterVolume((v / 100) ** 2);
  }, []);

  // ---------- ações (teclado e MIDI) ----------
  const runAction = useCallback(
    (a: ActionId, value: number) => {
      switch (a) {
        case 'fs-1': case 'fs-2': case 'fs-3': case 'fs-4':
          pressFootswitch(Number(a.slice(3)) - 1);
          break;
        case 'bank-next': changeBank(1); break;
        case 'bank-prev': changeBank(-1); break;
        case 'preset-next': stepPreset(1); break;
        case 'preset-prev': stepPreset(-1); break;
        case 'mode-toggle': setFsMode((m) => (m === 'preset' ? 'stomp' : 'preset')); break;
        case 'bypass': toggleBypass(); break;
        case 'exp-volume': changeVolume(Math.round(value * 100)); break;
        case 'exp-wah': {
          const w = preset.slots.findIndex((s) => s.type === WAH_TYPE);
          if (w >= 0) setKnob(w, 0, Math.round(value * 100));
          break;
        }
      }
    },
    [pressFootswitch, changeBank, stepPreset, toggleBypass, changeVolume, preset, setKnob],
  );

  // Teclado: ← → seleciona o bloco, Espaço liga/desliga o bloco selecionado,
  // 1–4 footswitches A–D, PgUp/PgDn bancos, M modo PRESET/STOMP, B bypass geral
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, select, textarea, [role="slider"]') || picker || showMidi || showImport || showSave) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (!preset.slots.length) return;
        setSlot(Math.max(0, Math.min(preset.slots.length - 1, slot + (e.key === 'ArrowRight' ? 1 : -1))));
      }
      else if (e.key === ' ') toggleSlot(slot);
      else if (e.key >= '1' && e.key <= '4') pressFootswitch(Number(e.key) - 1);
      else if (e.key === 'PageUp') changeBank(1);
      else if (e.key === 'PageDown') changeBank(-1);
      else if (e.key === 'm' || e.key === 'M') runAction('mode-toggle', 1);
      else if (e.key === 'b' || e.key === 'B') toggleBypass();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- MIDI: tratamento das mensagens ----------
  midiHandler.current = (e: MidiEvent) => {
    setMidiLog((l) => [e, ...l].slice(0, 12));
    if (!midi.enabled) return;
    if (midi.channel && e.channel !== midi.channel) return;

    if (learning) {
      if (e.kind === 'pc') return;
      const buf = learnBuffer.current ?? { events: [], timer: 0 };
      buf.events.push(e);
      if (!learnBuffer.current) {
        learnBuffer.current = buf;
        const action = learning;
        buf.timer = window.setTimeout(() => {
          const b = learnFrom(buf.events, action);
          learnBuffer.current = null;
          setLearning(null);
          if (b) {
            setMidi((s) => {
              const n = { ...s, bindings: [...s.bindings.filter((x) => x.action !== action), b] };
              saveMidiSettings(n);
              return n;
            });
            setMidiStatus(`${ACTIONS.find((a) => a.id === action)?.label}: ${describeEvent(e)}`);
          }
        }, 400);
      }
      return;
    }

    if (e.kind === 'pc') {
      if (midi.programChange) {
        const pos = e.number + midi.pcOffset;
        const li = pos < layout.length ? presetAt(pos) : -1;
        if (li >= 0) loadPreset(li);
        else setMidiStatus(`PC ${e.number}: posição ${pad2(pos + 1)} (${posLabel(pos)}) vazia`);
      }
      return;
    }
    for (const [a, v] of matchBindings(e, midi)) runAction(a, v);
  };

  const updateMidi = (s: MidiSettings) => {
    setMidi(s);
    saveMidiSettings(s);
  };

  // Liga o transporte escolhido
  useEffect(() => {
    const handler = (e: MidiEvent) => midiHandler.current(e);
    ble.current.listen(handler);
    ble.current.onStatus = (s) => {
      setMidiStatus(`Bluetooth: ${s}`);
      setBleConnected(ble.current.connected);
    };
    if (midi.transport === 'usb') {
      usb.current.onDevicesChanged = setUsbInputs;
      usb.current
        .open()
        .then(() => {
          usb.current.listen(midi.inputId, handler);
          setMidiStatus(`USB: ${usb.current.inputs().length} entrada(s) MIDI`);
        })
        .catch((err) => setMidiStatus(`USB: ${String(err instanceof Error ? err.message : err)}`));
    } else {
      usb.current.close();
      if (!ble.current.connected) {
        void ble.current.reconnectKnown().then((ok) => {
          if (!ok) setMidiStatus(ble.current.supported ? 'Bluetooth: não conectado' : 'Bluetooth: use Chrome ou Edge');
        });
      }
    }
  }, [midi.transport, midi.inputId]);

  const connectBle = async () => {
    try {
      await ble.current.choose();
    } catch (err) {
      const m = String(err instanceof Error ? err.message : err);
      // cancelar a janela do navegador não é erro
      setMidiStatus(/cancel/i.test(m) ? 'Bluetooth: nenhum aparelho escolhido' : `Bluetooth: ${m}`);
    }
    setBleConnected(ble.current.connected);
  };

  // ---------- áudio ----------
  const startAudio = async () => {
    try {
      await engine.current.start();
      setStarted(true);
      engine.current.setMasterVolume((volume / 100) ** 2);
      await changeSource(sourceKind, inputId);
    } catch (err) {
      setMessage(`Não consegui iniciar o áudio: ${String(err instanceof Error ? err.message : err)}`);
    }
  };
  const [lowLat, setLowLat] = useState(engine.current.lowLatency);
  /** Liga/desliga a latência mínima; com o áudio ligado, reinicia o áudio e conta se o navegador aceitou. */
  const toggleLowLatency = async () => {
    const on = !lowLat;
    setLowLat(on);
    if (!started) {
      await engine.current.setLowLatency(on);
      return;
    }
    const before = engine.current.latency();
    setStarted(false);
    try {
      await engine.current.setLowLatency(on);
      setStarted(true);
      engine.current.setMasterVolume((volume / 100) ** 2);
      await changeSource(sourceKind, inputId);
      const after = engine.current.latency();
      if (before && after) {
        const d = before.total - after.total;
        setMessage(
          `Latência ${on ? 'mínima ligada' : 'padrão'}: ${before.total.toFixed(1)} → ${after.total.toFixed(1)} ms. ` +
            (on
              ? d > 0.5
                ? `O navegador aceitou: ${d.toFixed(1)} ms a menos.`
                : 'O navegador não baixou o buffer neste aparelho (o driver da placa já está no mínimo ou não permite menos).'
              : '') +
            (on ? ' Se ouvir estalos, desligue.' : ''),
        );
      }
    } catch (err) {
      setMessage(`Não consegui reiniciar o áudio: ${String(err instanceof Error ? err.message : err)}`);
    }
  };
  const stopAudio = async () => {
    await engine.current.stop();
    setStarted(false);
  };
  const changeSource = async (kind: SourceKind, deviceId: string, file?: File) => {
    setSourceKind(kind);
    if (!engine.current.running && !started) return;
    try {
      if (kind === 'live') {
        await engine.current.setSource({ kind: 'live', deviceId: deviceId || undefined });
        setInputs(await engine.current.listInputs());
      } else if (kind === 'file' && file) await engine.current.setSource({ kind: 'file', file });
      else if (kind === 'test') await engine.current.setSource({ kind: 'test' });
      setMessage(null);
    } catch (err) {
      setMessage(`Entrada: ${String(err instanceof Error ? err.message : err)}`);
    }
  };

  const current = preset.slots[slot];
  const latLevel = !latency ? '' : latency.total > LATENCY_MAX_MS ? 'bad' : latency.total > LATENCY_OK_MS ? 'warm' : 'ok';
  const latTitle = latency
    ? [
        `Latência estimada (ida e volta): ${latency.total.toFixed(1)} ms`,
        `· entrada: ${latency.input !== null ? `${latency.input.toFixed(1)} ms` : latency.live ? 'o navegador não informa' : 'sem entrada ao vivo'}`,
        `· processamento: ${latency.base.toFixed(1)} ms`,
        `· saída: ${latency.output.toFixed(1)} ms`,
        `Bom: até ${LATENCY_OK_MS} ms · aceitável: até ${LATENCY_MAX_MS} ms · acima disso atrapalha tocar.`,
        ...(latLevel === 'bad'
          ? ['Para baixar: placa de áudio com driver próprio, fone com fio (Bluetooth soma 100 ms ou mais) e feche outros apps de áudio.']
          : []),
      ].join('\n')
    : 'Ligue o áudio para medir a latência';
  const rateWarn = (() => {
    if (!latency) return null;
    const off = [
      latency.deviceRate && latency.deviceRate !== SAMPLE_RATE ? `saída em ${latency.deviceRate / 1000} kHz` : '',
      latency.inputRate && latency.inputRate !== SAMPLE_RATE ? `entrada em ${latency.inputRate / 1000} kHz` : '',
    ].filter(Boolean);
    if (!off.length) return null;
    return (
      `A placa está com ${off.join(' e ')}, e o app trabalha a 44,1 kHz: o navegador reamostra, o que soma alguns ms.\n` +
      'No Windows: Configurações → Sistema → Som → escolha o dispositivo → Formato: 2 canais, 16 ou 24 bits, 44100 Hz ' +
      '(na entrada e na saída). Depois recarregue a página.'
    );
  })();
  const midiOn = midi.transport === 'bluetooth' ? bleConnected : usbInputs.length > 0;

  return (
    <div className="app">
      <header className="appbar">
        <div className="appbar-brand">Pedaleira Lab</div>
        <div className="appbar-group">
          {!started ? (
            <button className="primary" onClick={startAudio}>▶ Ligar áudio</button>
          ) : (
            <button onClick={stopAudio}>■ Pausar</button>
          )}
          <button
            className={`lowlat-button${lowLat ? ' on' : ''}`}
            onClick={() => void toggleLowLatency()}
            aria-pressed={lowLat}
            title="Pede ao navegador o menor buffer de áudio possível. Reinicia o áudio; se ouvir estalos, desligue."
          >
            ⚡ Latência mínima
          </button>
          <select value={sourceKind} onChange={(e) => void changeSource(e.target.value as SourceKind, inputId)} aria-label="Fonte">
            <option value="test">Loop de teste</option>
            <option value="live">Entrada ao vivo</option>
            <option value="file">Arquivo de áudio…</option>
          </select>
          {sourceKind === 'live' && (
            <select
              value={inputId}
              onChange={(e) => {
                setInputId(e.target.value);
                void changeSource('live', e.target.value);
              }}
              aria-label="Dispositivo de entrada"
            >
              <option value="">Entrada padrão</option>
              {inputs.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || 'Entrada sem nome'}
                </option>
              ))}
            </select>
          )}
          {sourceKind === 'file' && (
            <label className="file-button">
              Escolher…
              <input
                type="file"
                accept="audio/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void changeSource('file', inputId, f);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>
        <div className="appbar-group">
          <select value={presetIndex} onChange={(e) => loadPreset(Number(e.target.value))} aria-label="Preset">
            {layout.map((_, pos) => {
              const li = presetAt(pos);
              if (li < 0) return null;
              return (
                <option key={pos} value={li}>
                  {pad2(pos + 1)} · {posLabel(pos)} · {presetList[li].name}
                  {li >= factoryPresets.length
                    ? ''
                    : userPresets.some((u) => u.id === presetList[li].id)
                      ? ' (fábrica, editado)'
                      : ' (fábrica)'}
                </option>
              );
            })}
          </select>
          <button onClick={savePreset} disabled={!dirty} title="Grava no mesmo lugar (banco e footswitch)">
            Salvar{dirty ? '*' : ''}
          </button>
          <button onClick={saveAs}>Salvar como…</button>
          <button onClick={() => downloadPreset(preset)}>Exportar</button>
          <button onClick={() => setShowImport(true)}>Importar .prst…</button>
          {isUser && <button onClick={deletePreset}>Apagar</button>}
          {factoryEdited && (
            <button onClick={restoreFactory} title="Descarta a sua versão e volta ao preset de fábrica original">
              Restaurar fábrica
            </button>
          )}
          <button className={`midi-button${midiOn ? ' on' : ''}`} onClick={() => setShowMidi(true)}>
            <span className="dot" aria-hidden /> MIDI {midi.transport === 'bluetooth' ? 'BT' : 'USB'}
          </button>
          <button
            className="theme-button"
            onClick={cycleTheme}
            title={`Tema: ${themeInfo[1]} (clique para trocar)`}
            aria-label={`Tema: ${themeInfo[1]}`}
          >
            {themeInfo[2]}
          </button>
        </div>
      </header>

      {message && (
        <div className="message" role="alert">
          {message} <button onClick={() => setMessage(null)}>ok</button>
        </div>
      )}

      <main className="stage">
        <Racks engine={engine.current} started={started} onStart={startAudio} live={sourceKind === 'live'} />

        <div className="device" aria-label="Pedaleira">
          <div className="device-screws" aria-hidden>
            <i /><i /><i /><i />
          </div>

          <div className="console">
            {/* ---------- tela + teclas ---------- */}
            <div className="console-left">
              <div className="display lcd">
                <div className="lcd-bar" style={{ '--c': presetColor(preset) } as React.CSSProperties}>
                  <span className="lcd-pos">{curPos >= 0 ? posLabel(curPos) : '—'}</span>
                  <span className="lcd-name">{preset.name}</span>
                  {dirty && <em>editado</em>}
                </div>
                <div className="lcd-status">
                  <span className={`pill${fsMode === 'stomp' ? ' warm' : ''}`}>{fsMode === 'preset' ? 'PRESET' : 'STOMP'}</span>
                  <span className={`pill${midiOn ? ' ok' : ''}`} title={midiStatus}>
                    {midi.transport === 'bluetooth' ? 'BT' : 'USB'} {midiOn ? '●' : '○'}
                  </span>
                  <span className={`pill lat ${latLevel}`} title={latTitle}>
                    LAT {latency ? `${latency.total.toFixed(0)} ms` : '—'}
                    {latency?.live && latency.input === null ? '+' : ''}
                  </span>
                  {bypass && <span className="pill bad">BYPASS</span>}
                  {meter.limiting && <span className="pill warm" title="O limitador de saída está segurando o volume: baixe o LEVEL do amp ou do preset">LIMIT</span>}
                  {rateWarn && (
                    <span className="pill warm" title={rateWarn}>
                      {((latency?.deviceRate && latency.deviceRate !== SAMPLE_RATE ? latency.deviceRate : latency?.inputRate) ?? 0) / 1000} kHz
                    </span>
                  )}
                  <DispMeters meter={meter} />
                </div>

                <ChainView
                  slots={preset.slots}
                  selected={slot}
                  maxSlots={info?.slotCount ?? MAX_SLOTS}
                  nameOf={nameOf}
                  fsOf={fsOf}
                  onSelect={setSlot}
                  onToggle={toggleSlot}
                  onAdd={() => setPicker({ mode: 'add', slot: preset.slots.length })}
                />

                <div className="lcd-place">
                  <PlaceControl
                    pos={curPos}
                    bankCount={bankCount}
                    nameAt={(pos) => {
                      const li = pos < layout.length ? presetAt(pos) : -1;
                      return li >= 0 ? presetList[li].name : null;
                    }}
                    presetName={preset.name}
                    custom={savedLayout !== null}
                    onPlace={placePreset}
                    onReset={() => {
                      if (window.confirm('Voltar à ordem padrão (fábrica, depois os seus, na ordem da lista)?')) updateLayout(null);
                    }}
                  />
                </div>

                <div className="disp-foot">
                  <span>{info ? `núcleo v${info.version} · ${info.sampleRate / 1000} kHz · 64 amostras` : 'núcleo não carregado'}</span>
                  {latency && (
                    <span className={`lat-foot ${latLevel}`} title={latTitle}>
                      latência {latency.total.toFixed(1)} ms
                      {latLevel === 'bad' ? ' — ALTA' : latLevel === 'warm' ? ' — no limite' : ''}
                      {latency.live && latency.input === null ? ' (+ entrada, não informada)' : ''}
                    </span>
                  )}
                  {meter.faults > 0 && <span className="bad">{meter.faults} falha(s)</span>}
                  <span className="disp-midi">{midiStatus}</span>
                </div>
              </div>

              <div className="softkeys">
                <button className="softkey" onClick={() => changeBank(-1)} aria-label="Banco anterior">
                  BANK ◀
                </button>
                <div className="softkey-bank">
                  <small>BANCO</small>
                  <strong>{bank + 1}</strong>
                </div>
                <button className="softkey" onClick={() => changeBank(1)} aria-label="Próximo banco">
                  BANK ▶
                </button>
                <button
                  className={`softkey${fsMode === 'stomp' ? ' on' : ''}`}
                  onClick={() => setFsMode((m) => (m === 'preset' ? 'stomp' : 'preset'))}
                  title="Modo dos footswitches (tecla M)"
                >
                  {fsMode === 'preset' ? 'PRESET' : 'STOMP'}
                </button>
                <button className={`softkey bypass${bypass ? ' on' : ''}`} onClick={toggleBypass} aria-pressed={bypass}>
                  BYPASS
                </button>
                <div className="softkey-knob">
                  <Knob value={volume} min={0} max={100} label="VOL" display={`${volume}`} size={50} onChange={changeVolume} />
                </div>
              </div>
            </div>

            {/* ---------- painel do bloco: knobs e botões de módulo ---------- */}
            <div className="console-right">
              <ParamPanel
                slot={current}
                similar={nameOf(slot)}
                index={slot}
                count={preset.slots.length}
                activeParam={null}
                fs={fsOf(slot)}
                manualStomps={!!preset.manualStomps}
                onFs={(f) => setStompFs(slot, f)}
                onFsAuto={autoStomps}
                irNames={irNames}
                onKnob={(k, v) => setKnob(slot, k, v)}
                onToggle={() => toggleSlot(slot)}
                onMove={(d) => moveSlot(slot, d)}
                onReplace={() => setPicker({ mode: 'replace', slot })}
                onRemove={() => removeSlot(slot)}
                onIr={setIr}
                onIrFile={(f) => void addIrFile(f)}
                onIrForget={(n) => void forgetIr(n)}
              />

              <div className="module-row" role="group" aria-label="Botões de módulo">
                {Array.from({ length: info?.slotCount ?? MAX_SLOTS }, (_, i) => {
                  const s = preset.slots[i];
                  const fx = s ? effectOf(s.type) : undefined;
                  return (
                    <button
                      key={i}
                      className={`module-btn${s?.on ? ' on' : ''}${i === slot && s ? ' selected' : ''}`}
                      style={{ '--c': s ? colorOf(s.type) : 'transparent' } as React.CSSProperties}
                      disabled={!s}
                      onClick={() => {
                        setSlot(i);
                        toggleSlot(i);
                      }}
                      title={fx ? `${nameOf(i) ?? fx.short}: liga/desliga` : 'vazio'}
                    >
                      <i aria-hidden />
                      <span>{fx ? (nameOf(i) ?? fx.short) : '—'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <FootswitchRow switches={footswitches} onPress={pressFootswitch} />
          <div className="device-brand">PEDALEIRA LAB</div>
        </div>

        <p className="hint">
          Teclado: 1–4 footswitches · PgUp/PgDn banco · M modo · ← → bloco · Espaço liga/desliga o bloco · B bypass
        </p>
      </main>

      <footer className="footer">
        <div className="foot-links">
          <span>
            Feito por <b>David Falcão Neto</b>
          </span>
          <a href="https://www.instagram.com/davidfalcaoneto/" target="_blank" rel="noopener noreferrer">Instagram</a>
          <a href="https://www.linkedin.com/in/davidfalcaoneto/" target="_blank" rel="noopener noreferrer">LinkedIn</a>
          <a href="https://github.com/davidfalcaoneto" target="_blank" rel="noopener noreferrer">GitHub</a>
          <a className="coffee" href="https://buymeacoffee.com/davidfalcaoneto" target="_blank" rel="noopener noreferrer">
            ☕ Buy me a coffee
          </a>
        </div>
        <div className="foot-note">
        Efeitos e amps: engine do{' '}
        <a href="https://github.com/freelender/frost-gp5" target="_blank" rel="noreferrer">
          Frost
        </a>{' '}
        (MIT). Modelos inspirados em equipamentos conhecidos; não são emulações exatas nem endossadas. IR embutido: Jesters
        &ldquo;Cookie Monster&rdquo; (CC0).
        </div>
      </footer>

      {picker && (
        <EffectPicker
          title={picker.mode === 'add' ? 'Incluir bloco' : `Editar bloco ${picker.slot + 1}`}
          current={picker.mode === 'replace' ? preset.slots[picker.slot]?.type : undefined}
          problemFor={(t) => problemFor(t, picker.mode === 'replace' ? picker.slot : null)}
          onPick={pickEffect}
          onClose={() => setPicker(null)}
        />
      )}

      {showSave && (
        <SaveDialog
          initialName={isUser ? preset.name : `${preset.name} (meu)`.slice(0, 24)}
          initialPos={firstFree()}
          bankCount={bankCount}
          occupantAt={occupantAt}
          onSave={saveAt}
          onClose={() => setShowSave(false)}
        />
      )}

      {showImport && (
        <ImportPanel
          report={importReport}
          busy={importBusy}
          userCount={userPresets.length}
          namesCount={Object.keys(names).length}
          namesOn={namesOn}
          onFiles={(f) => void importFiles(f)}
          onNamesFile={(f) => void loadNamesFile(f)}
          onNamesOn={(on) => {
            setNamesOn(on);
            saveNamesOn(on);
          }}
          onClearNames={() => {
            setNames({});
            saveNames({});
          }}
          onClearUser={clearUserPresets}
          onClose={() => setShowImport(false)}
        />
      )}

      {showMidi && (
        <MidiPanel
          settings={midi}
          bleSupported={ble.current.supported}
          bleDevice={ble.current.deviceName}
          bleConnected={bleConnected}
          usbInputs={usbInputs}
          status={midiStatus}
          log={midiLog}
          learning={learning}
          onChange={updateMidi}
          onBleConnect={() => void connectBle()}
          onBleDisconnect={() => {
            ble.current.disconnect();
            setBleConnected(false);
          }}
          onLearn={(a) => {
            if (learnBuffer.current) clearTimeout(learnBuffer.current.timer);
            learnBuffer.current = null;
            setLearning(a);
          }}
          onClose={() => {
            setLearning(null);
            setShowMidi(false);
          }}
        />
      )}
    </div>
  );
}

function DispMeters({ meter }: { meter: Meter }) {
  const bar = (v: number, label: string) => {
    const db = v > 0 ? 20 * Math.log10(v) : -Infinity;
    const t = Math.max(0, Math.min(1, (db + 60) / 60));
    return (
      <div className="dmeter" title={`${label}: ${Number.isFinite(db) ? db.toFixed(1) : '-∞'} dBFS`}>
        <span>{label}</span>
        <div className="dmeter-track">
          <div className={`dmeter-fill${v >= 0.99 ? ' clip' : ''}`} style={{ width: `${t * 100}%` }} />
        </div>
      </div>
    );
  };
  return (
    <div className="dmeters">
      {bar(meter.inPeak, 'IN')}
      {bar(meter.outPeak, 'OUT')}
    </div>
  );
}

const FS_LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Mostra e muda a posição (banco + footswitch) do preset atual. Escolher o BANK só mostra aquele banco; o preset
 * muda de lugar apenas ao clicar numa letra A–D. Se a posição estiver ocupada, pede confirmação antes de trocar.
 */
function PlaceControl(props: {
  pos: number;
  bankCount: number;
  nameAt: (pos: number) => string | null;
  presetName: string;
  custom: boolean;
  onPlace: (pos: number) => void;
  onReset: () => void;
}) {
  const { pos, bankCount, nameAt, presetName, custom, onPlace, onReset } = props;
  const curBank = pos >= 0 ? Math.floor(pos / BANK_SIZE) : 0;
  const [viewBank, setViewBank] = useState(curBank);
  // volta a mostrar o banco do preset quando o preset (ou o lugar dele) muda
  useEffect(() => setViewBank(curBank), [curBank, pos]);
  const move = (p: number) => {
    const other = nameAt(p);
    if (other) {
      const back = pos >= 0 ? posLabel(pos) : 'o fim da lista';
      if (!window.confirm(`Mover "${presetName}" para ${posLabel(p)}?\n"${other}" vai para ${back}.`)) return;
    }
    onPlace(p);
  };
  return (
    <div className="disp-place" aria-label="Posição do preset">
      <small>BANK</small>
      <select
        value={viewBank}
        onChange={(e) => setViewBank(Number(e.target.value))}
        aria-label="Banco"
        title="Escolha o banco e clique numa letra para mover o preset para lá"
      >
        {Array.from({ length: bankCount + 1 }, (_, b) => (
          <option key={b} value={b}>
            {b + 1}
          </option>
        ))}
      </select>
      <div className="seg mini" role="radiogroup" aria-label="Footswitch do preset">
        {FS_LETTERS.map((l, k) => {
          const p = viewBank * BANK_SIZE + k;
          const here = p === pos;
          const other = nameAt(p);
          return (
            <button
              key={l}
              role="radio"
              aria-checked={here}
              className={here ? 'on' : other ? 'taken' : ''}
              onClick={() => !here && move(p)}
              title={here ? 'Posição atual' : `Mover para ${viewBank + 1}${l}${other ? ` (ocupada por "${other}": troca de lugar)` : ' (vazia)'}`}
            >
              {l}
            </button>
          );
        })}
      </div>
      {custom && (
        <button className="mini" onClick={onReset} title="Voltar à ordem padrão">
          ↺
        </button>
      )}
    </div>
  );
}
