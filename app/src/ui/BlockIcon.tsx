// Ícones dos blocos (desenho próprio, traço simples), por categoria do catálogo; gabinete e EQ têm ícone próprio.
import { effectOf } from '../catalog/catalog';

const CAB_TYPES = new Set([3]);
const EQ_TYPES = new Set([2, 31, 59, 36, 37, 38]);

export function BlockIcon({ type, size = 28 }: { type: number; size?: number }) {
  const fx = effectOf(type);
  let key = fx ? fx.category : -1;
  if (CAB_TYPES.has(type)) key = 100;
  else if (EQ_TYPES.has(type)) key = 101;

  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  let body: JSX.Element;
  switch (key) {
    case 0: // overdrive: onda suavemente cortada
      body = <path {...p} d="M3 16c3 0 3-8 6-8s3 8 6 8 3-8 6-8 3 8 6 8" />;
      break;
    case 1: // distorção: onda quadrada
      body = <path {...p} d="M3 18V10h5v8h5v-8h5v8h5v-8h6" />;
      break;
    case 2: // delay: repetições que diminuem
      body = (
        <g {...p}>
          <path d="M5 20V8" />
          <path d="M12 20v-9" strokeOpacity={0.75} />
          <path d="M19 20v-6" strokeOpacity={0.5} />
          <path d="M26 20v-3" strokeOpacity={0.3} />
        </g>
      );
      break;
    case 3: // reverb: arcos
      body = (
        <g {...p}>
          <path d="M8 22a6 6 0 0 1 0-12" />
          <path d="M14 24a10 10 0 0 1 0-16" strokeOpacity={0.7} />
          <path d="M20 26a14 14 0 0 1 0-20" strokeOpacity={0.4} />
        </g>
      );
      break;
    case 4: // modulação: senoide dupla
      body = (
        <g {...p}>
          <path d="M3 14c4-8 8-8 12 0s8 8 12 0" />
          <path d="M3 18c4-8 8-8 12 0s8 8 12 0" strokeOpacity={0.45} />
        </g>
      );
      break;
    case 5: // dinâmica: curva de compressor
      body = (
        <g {...p}>
          <path d="M4 24h22M4 24V4" strokeOpacity={0.4} />
          <path d="M5 23 15 13l11-5" />
        </g>
      );
      break;
    case 7: // amp: cabeçote com knobs
      body = (
        <g {...p}>
          <rect x="3" y="8" width="24" height="14" rx="2" />
          <circle cx="9" cy="17" r="1.6" fill="currentColor" />
          <circle cx="15" cy="17" r="1.6" fill="currentColor" />
          <circle cx="21" cy="17" r="1.6" fill="currentColor" />
          <path d="M6 12h18" strokeOpacity={0.5} />
        </g>
      );
      break;
    case 8: // pitch: setas de oitava
      body = <path {...p} d="M9 24V6m-5 5 5-5 5 5M21 6v18m-5-5 5 5 5-5" />;
      break;
    case 100: // gabinete: caixa com falante
      body = (
        <g {...p}>
          <rect x="4" y="4" width="22" height="22" rx="2" />
          <circle cx="15" cy="15" r="6.5" />
          <circle cx="15" cy="15" r="2" fill="currentColor" />
        </g>
      );
      break;
    case 101: // EQ: faders
      body = (
        <g {...p}>
          <path d="M7 5v20M15 5v20M23 5v20" strokeOpacity={0.4} />
          <path d="M4 18h6M12 10h6M20 15h6" />
        </g>
      );
      break;
    default: // utilitário
      body = (
        <g {...p}>
          <circle cx="15" cy="15" r="9" />
          <path d="M15 9v6l4 3" />
        </g>
      );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" aria-hidden className="block-icon">
      {body}
    </svg>
  );
}
