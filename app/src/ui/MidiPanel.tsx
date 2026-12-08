// Configuração de MIDI: conexão Bluetooth (principal) ou USB, canal, Program Change, monitor e "aprender" para cada ação.
import { ACTIONS, describeBinding, describeEvent, type ActionId, type MidiEvent, type MidiSettings } from '../midi/midi';

interface Props {
  settings: MidiSettings;
  bleSupported: boolean;
  bleDevice: string | null;
  bleConnected: boolean;
  usbInputs: { id: string; name: string }[];
  status: string;
  log: MidiEvent[];
  learning: ActionId | null;
  onChange: (s: MidiSettings) => void;
  onBleConnect: () => void;
  onBleDisconnect: () => void;
  onLearn: (a: ActionId | null) => void;
  onClose: () => void;
}

export function MidiPanel(props: Props) {
  const { settings, bleSupported, bleDevice, bleConnected, usbInputs, status, log, learning } = props;
  const { onChange, onBleConnect, onBleDisconnect, onLearn, onClose } = props;
  const set = (patch: Partial<MidiSettings>) => onChange({ ...settings, ...patch });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal midi" role="dialog" aria-label="MIDI" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>MIDI · controlador de pé</h2>
          <button onClick={onClose} aria-label="Fechar">✕</button>
        </div>

        <div className="midi-body">
          <section>
            <h3>Conexão</h3>
            <div className="midi-row">
              <label>
                <input type="checkbox" checked={settings.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> MIDI ligado
              </label>
              <div className="seg" role="radiogroup" aria-label="Transporte">
                <button
                  role="radio"
                  aria-checked={settings.transport === 'bluetooth'}
                  className={settings.transport === 'bluetooth' ? 'on' : ''}
                  onClick={() => set({ transport: 'bluetooth' })}
                >
                  Bluetooth
                </button>
                <button
                  role="radio"
                  aria-checked={settings.transport === 'usb'}
                  className={settings.transport === 'usb' ? 'on' : ''}
                  onClick={() => set({ transport: 'usb' })}
                >
                  USB
                </button>
              </div>
            </div>

            {settings.transport === 'bluetooth' ? (
              <div className="midi-row">
                {bleConnected ? (
                  <>
                    <span className="bt-pill on">● {bleDevice}</span>
                    <button onClick={onBleDisconnect}>Desconectar</button>
                    <button onClick={onBleConnect}>Trocar aparelho…</button>
                  </>
                ) : (
                  <button className="primary" onClick={onBleConnect} disabled={!bleSupported}>
                    Conectar via Bluetooth…
                  </button>
                )}
              </div>
            ) : (
              <div className="midi-row">
                <select value={settings.inputId} onChange={(e) => set({ inputId: e.target.value })} aria-label="Dispositivo MIDI USB">
                  <option value="">Todas as entradas USB</option>
                  {usbInputs.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <p className="midi-status" role="status">
              {status}
            </p>
            {settings.transport === 'bluetooth' && (
              <p className="midi-tip">
                Ligue a Chocolate Plus com o Bluetooth ativo e <b>não</b> a pareie nas configurações do Windows: o app conecta
                direto. Na lista do navegador aparecem só aparelhos BLE MIDI. Se a conexão cair, o app reconecta sozinho. Depois de
                recarregar a página, clique em Conectar de novo.
                {!bleSupported && ' Este navegador não tem Web Bluetooth: use Chrome ou Edge.'}
              </p>
            )}
          </section>

          <section>
            <h3>Presets</h3>
            <div className="midi-row">
              <label>
                <input
                  type="checkbox"
                  checked={settings.programChange}
                  onChange={(e) => set({ programChange: e.target.checked })}
                />{' '}
                Program Change carrega preset
              </label>
              <label>
                PC 0 ={' '}
                <select value={settings.pcOffset} onChange={(e) => set({ pcOffset: Number(e.target.value) })} aria-label="Deslocamento">
                  {[0, 1, 2, 3, 4, 8].map((o) => (
                    <option key={o} value={o}>
                      preset {String(o + 1).padStart(2, '0')}
                    </option>
                  ))}
                </select>
              </label>
              <select value={settings.channel} onChange={(e) => set({ channel: Number(e.target.value) })} aria-label="Canal">
                <option value={0}>Qualquer canal</option>
                {Array.from({ length: 16 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    Canal {i + 1}
                  </option>
                ))}
              </select>
            </div>
            <p className="midi-tip">
              No modo de preset, a Chocolate manda um Program Change por footswitch, e os bancos andam de 4 em 4. Isso casa com os
              bancos daqui. Nos modos de CC, ligue cada botão a uma ação abaixo com <b>Aprender</b>: clique, depois pise no botão.
            </p>
          </section>

          <section>
            <h3>Ações</h3>
            <div className="midi-actions">
              {ACTIONS.map((a) => {
                const b = settings.bindings.find((x) => x.action === a.id);
                const isLearning = learning === a.id;
                return (
                  <div key={a.id} className={`midi-action${isLearning ? ' learning' : ''}`}>
                    <span className="midi-action-name">{a.label}</span>
                    <span className="midi-action-binding">{isLearning ? 'pise no botão…' : b ? describeBinding(b) : '—'}</span>
                    <button onClick={() => onLearn(isLearning ? null : a.id)}>{isLearning ? 'Cancelar' : 'Aprender'}</button>
                    <button
                      disabled={!b}
                      onClick={() => set({ bindings: settings.bindings.filter((x) => x.action !== a.id) })}
                      aria-label={`Limpar ${a.label}`}
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <section>
            <h3>Monitor</h3>
            <ol className="midi-log">
              {log.length === 0 && <li className="muted">nenhuma mensagem ainda</li>}
              {log.map((e, i) => (
                <li key={i}>
                  {describeEvent(e)} <span className="muted">· {e.input}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
