// IRs carregados pelo usuário, guardados no navegador (IndexedDB) para voltarem depois de recarregar a página.
// Guarda as amostras já decodificadas (mono, 44,1 kHz), cortadas: o núcleo só usa as primeiras 512.
const DB_NAME = 'pedaleira-lab';
const STORE = 'irs';
/** Amostras guardadas por IR (folga sobre as 512 usadas, para a normalização e trocas futuras do núcleo). */
export const IR_KEEP_SAMPLES = 8192;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB indisponível'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error ?? req.error);
        };
      }),
  );
}

export async function saveStoredIr(name: string, samples: Float32Array): Promise<void> {
  await run('readwrite', (s) => s.put(samples.slice(0, IR_KEEP_SAMPLES), name));
}

export async function deleteStoredIr(name: string): Promise<void> {
  await run('readwrite', (s) => s.delete(name));
}

/** Todos os IRs guardados. Sem IndexedDB (janela privada, bloqueio), devolve vazio. */
export async function loadStoredIrs(): Promise<Map<string, Float32Array>> {
  try {
    const [keys, values] = await Promise.all([
      run('readonly', (s) => s.getAllKeys()),
      run('readonly', (s) => s.getAll() as IDBRequest<Float32Array[]>),
    ]);
    const out = new Map<string, Float32Array>();
    keys.forEach((k, i) => {
      if (typeof k === 'string' && values[i] instanceof Float32Array) out.set(k, values[i]);
    });
    return out;
  } catch {
    return new Map();
  }
}
