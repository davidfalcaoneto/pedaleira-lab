// Importar presets (.prst da GP-5/GP-50 e .json do app) e configurar os nomes de modelos similares.
import { useState } from 'react';

export interface ImportReportItem {
  file: string;
  name: string;
  device: string;
  notes: string[];
  error?: string;
}

interface Props {
  report: ImportReportItem[] | null;
  busy: boolean;
  userCount: number;
  namesCount: number;
  namesOn: boolean;
  onFiles: (files: File[]) => void;
  onNamesFile: (file: File) => void;
  onNamesOn: (on: boolean) => void;
  onClearNames: () => void;
  onClearUser: () => void;
  onClose: () => void;
}

/** Atributos de seleção de pasta (Chrome/Edge); o React não os tipa. */
const folderAttrs = { webkitdirectory: '', directory: '' } as Record<string, string>;

export function ImportPanel(props: Props) {
  const { report, busy, userCount, namesCount, namesOn, onFiles, onNamesFile, onNamesOn, onClearNames, onClearUser, onClose } = props;
  const [showAll, setShowAll] = useState(false);
  const ok = report?.filter((r) => !r.error) ?? [];
  const errors = report?.filter((r) => r.error) ?? [];
  const withNotes = ok.filter((r) => r.notes.length);
  const listed = showAll ? report ?? [] : [...errors, ...withNotes];

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter((f) => /\.(prst|json)$/i.test(f.name));
    if (files.length) onFiles(files);
    e.target.value = '';
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal import" role="dialog" aria-label="Importar presets" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Importar presets</h2>
          <button onClick={onClose} aria-label="Fechar">✕</button>
        </div>

        <div className="midi-body">
          <section>
            <h3>Arquivos .prst (GP-5 e GP-50) ou .json</h3>
            <div className="midi-row">
              <label className="file-button primary-like">
                Escolher arquivos…
                <input type="file" multiple accept=".prst,.json" onChange={pick} />
              </label>
              <label className="file-button">
                Escolher pasta…
                <input type="file" multiple {...folderAttrs} onChange={pick} />
              </label>
              <span className="muted">ou arraste os arquivos para a janela</span>
            </div>
            <p className="midi-tip">
              Cada bloco vira o modelo mais parecido do app, com a mesma ordem, o mesmo liga/desliga e ajustes equivalentes. O
              som é aproximado: os modelos e os IRs de gabinete da pedaleira não estão no app. Os presets entram em ordem de
              nome de arquivo (11, 12, 13, 14 = banco seguinte, e assim por diante).
            </p>
            {userCount > 0 && (
              <div className="midi-row">
                <span className="muted">{userCount} preset(s) do usuário guardados neste navegador.</span>
                <button onClick={onClearUser}>Apagar todos os do usuário…</button>
              </div>
            )}
          </section>

          {busy && <p className="midi-status">Importando…</p>}
          {report && (
            <section>
              <h3>Relatório</h3>
              <p className="midi-status">
                {ok.length} importado(s), {withNotes.length} com avisos, {errors.length} com erro.
              </p>
              <ol className="import-list">
                {listed.map((r, i) => (
                  <li key={i} className={r.error ? 'bad' : ''}>
                    <strong>{r.name || r.file}</strong> <span className="muted">· {r.device} · {r.file}</span>
                    {r.error && <div>erro: {r.error}</div>}
                    {r.notes.length > 0 && (
                      <ul>
                        {r.notes.map((n, k) => (
                          <li key={k}>{n}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
                {!listed.length && <li className="muted">Nenhum aviso: tudo convertido direto.</li>}
              </ol>
              {report.length > listed.length || showAll ? (
                <button onClick={() => setShowAll((v) => !v)}>{showAll ? 'Só os com aviso' : `Ver todos (${report.length})`}</button>
              ) : null}
            </section>
          )}

          <section>
            <h3>Nomes dos modelos similares</h3>
            <div className="midi-row">
              <label>
                <input type="checkbox" checked={namesOn} onChange={(e) => onNamesOn(e.target.checked)} disabled={!namesCount} /> Mostrar
                nomes similares nos blocos
              </label>
              <label className="file-button">
                Carregar arquivo de nomes…
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onNamesFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
              {namesCount > 0 && <button onClick={onClearNames}>Esquecer nomes</button>}
            </div>
            <p className="midi-tip">
              {namesCount > 0 ? `${namesCount} nomes carregados. ` : 'Nenhum nome carregado. '}
              Os nomes não vêm com o app: carregue um arquivo do seu computador, como o catálogo <code>fxid_ring_gp5.json</code> /{' '}
              <code>fxid_ring.json</code> do projeto valeton-gp50, ou um JSON simples <code>{'{"id": "nome"}'}</code>. Eles ficam só
              neste navegador. O bloco mostra o nome similar e, menor, o modelo do app que toca de fato (≈).
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
