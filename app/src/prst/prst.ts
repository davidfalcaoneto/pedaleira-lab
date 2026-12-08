// Leitor de arquivos .prst da GP-5 (507 bytes) e da GP-50 (552 bytes). Só leitura.
//
// Layout conforme documentado pelo projeto valeton-gp50 (https://github.com/drewmerc302/valeton-gp50, MIT):
//   0x00  cabeçalho "GP-5" / "GP-50"            0x14  CRC-8 (não conferido aqui: arquivos do próprio usuário)
//   0x19  nome, 16 bytes ASCII                    0x29  corpo em registros
//   registro 03 30 28 00: 10 modelos de 4 bytes   [id baixo 0..2][categoria]  -> id = categoria<<24 | baixo
//   registro 01 30 04 00: máscara de 32 bits      bit k = bloco k ligado
//   registro 02 30 0a 00: ordem da cadeia         ordem[posição] = bloco (permutação de 0..9)
//   registro 04 30 40 01: 80 floats               bloco k usa floats[k*8 .. k*8+7]
// Os 10 blocos ficam em posições fixas: ruído, pré, drive, amp, gabinete, EQ, modulação, delay, reverb, captura.

export type PrstDevice = 'GP-5' | 'GP-50';

export const BLOCK_ROLES = ['NR', 'PRE', 'DST', 'AMP', 'CAB', 'EQ', 'MOD', 'DLY', 'RVB', 'NS'] as const;
export type BlockRole = (typeof BLOCK_ROLES)[number];

export interface PrstBlock {
  /** posição fixa do bloco no arquivo (0..9) */
  index: number;
  role: BlockRole;
  /** identificador do modelo: categoria << 24 | id */
  model: number;
  /** só para o bloco de captura (NS): número da captura, 0 = vazio */
  captureSlot: number;
  on: boolean;
  /** os 8 parâmetros do bloco, na ordem do arquivo */
  params: number[];
}

export interface PrstPreset {
  device: PrstDevice;
  name: string;
  blocks: PrstBlock[];
  /** ordem da cadeia: índices de bloco, da entrada para a saída */
  order: number[];
}

const REC_MODELS = [0x03, 0x30, 0x28, 0x00];
const REC_BYPASS = [0x01, 0x30, 0x04, 0x00];
const REC_ORDER = [0x02, 0x30, 0x0a, 0x00];
const REC_PARAMS = [0x04, 0x30, 0x40, 0x01];
const NAME_OFF = 0x19;
const NAME_LEN = 16;
const N_BLOCKS = 10;

function find(b: Uint8Array, needle: number[], from = 0): number {
  outer: for (let i = from; i <= b.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (b[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

function detect(b: Uint8Array): PrstDevice {
  const head = String.fromCharCode(...b.subarray(0, 5));
  if (head === 'GP-50') return 'GP-50';
  if (head.startsWith('GP-5') && b[4] === 0) return 'GP-5';
  if (b.length === 552) return 'GP-50';
  if (b.length === 507) return 'GP-5';
  throw new Error(`não parece um .prst da GP-5/GP-50 (${b.length} bytes)`);
}

export function parsePrst(bytes: ArrayBuffer | Uint8Array): PrstPreset {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const device = detect(b);
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);

  let name = '';
  for (let i = NAME_OFF; i < NAME_OFF + NAME_LEN && i < b.length; i++) {
    if (b[i] === 0) break;
    name += String.fromCharCode(b[i]);
  }
  name = name.trim();

  const m = find(b, REC_MODELS, NAME_OFF + NAME_LEN);
  if (m < 0 || m + 4 + N_BLOCKS * 4 > b.length) throw new Error('registro de modelos não encontrado');
  const by = find(b, REC_BYPASS, NAME_OFF + NAME_LEN);
  const mask = by >= 0 ? view.getUint32(by + 4, true) : 0xffffffff;
  const pr = find(b, REC_PARAMS, NAME_OFF + NAME_LEN);
  const or = find(b, REC_ORDER, NAME_OFF + NAME_LEN);

  const blocks: PrstBlock[] = [];
  for (let k = 0; k < N_BLOCKS; k++) {
    const r = m + 4 + k * 4;
    const low = b[r] | (b[r + 1] << 8) | (b[r + 2] << 16);
    const params: number[] = [];
    for (let j = 0; j < 8; j++) {
      const off = pr + 4 + (k * 8 + j) * 4;
      params.push(pr >= 0 && off + 4 <= b.length ? view.getFloat32(off, true) : 0);
    }
    blocks.push({
      index: k,
      role: BLOCK_ROLES[k],
      model: ((b[r + 3] << 24) | low) >>> 0,
      captureSlot: b[r],
      on: ((mask >>> k) & 1) === 1,
      params,
    });
  }

  let order = Array.from({ length: N_BLOCKS }, (_, i) => i);
  if (or >= 0 && or + 4 + N_BLOCKS <= b.length) {
    const o = Array.from(b.subarray(or + 4, or + 4 + N_BLOCKS));
    if (new Set(o).size === N_BLOCKS && o.every((v) => v < N_BLOCKS)) order = o;
  }

  return { device, name, blocks, order };
}
