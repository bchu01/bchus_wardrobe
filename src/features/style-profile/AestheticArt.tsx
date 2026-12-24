import type { StyleWordRule } from '../../core/stylist/types';

type TopShape = 'tee' | 'knit' | 'hoodie' | 'polo';
type Layer = 'none' | 'blazer' | 'jacket' | 'coat';
type Bottom = 'long' | 'short';

interface Look {
  top: string;
  layer: string | null;
  bottom: string;
  shoes: string;
  /** Four colors for the palette strip. */
  palette: [string, string, string, string];
  topShape: TopShape;
  layerShape: Layer;
  bottomShape: Bottom;
}

/** Original flat illustrations for each aesthetic in the style rules (palette + simple silhouettes). */
const LOOKS: Record<string, Look> = {
  minimalist: look('#f7f7f5', null, '#1c1c1c', '#f7f7f5', ['#f7f7f5', '#1c1c1c', '#9a9a9a', '#efe6d2'], 'tee'),
  monochrome: look('#3f6fb5', null, '#1f2d4d', '#1f2d4d', ['#1f2d4d', '#3f6fb5', '#a9c6e8', '#6d86b0'], 'knit'),
  'all-black': look('#1c1c1c', '#2b2b2b', '#1c1c1c', '#1c1c1c', ['#1c1c1c', '#2b2b2b', '#3a3a3a', '#9a9a9a'], 'tee', 'jacket'),
  colorful: look('#e07b39', null, '#3f6fb5', '#e9c84a', ['#e07b39', '#3f6fb5', '#e9c84a', '#c0392b'], 'tee'),
  neutral: look('#efe6d2', null, '#d8c7a8', '#6e4b32', ['#efe6d2', '#d8c7a8', '#b7a77a', '#6e4b32'], 'knit'),
  classic: look('#f7f7f5', '#1f2d4d', '#9a9a9a', '#6e4b32', ['#1f2d4d', '#f7f7f5', '#c19a6b', '#6e4b32'], 'tee', 'blazer'),
  preppy: look('#a9c6e8', null, '#b7a77a', '#6e4b32', ['#a9c6e8', '#b7a77a', '#1f2d4d', '#c0392b'], 'polo'),
  streetwear: look('#6b6b3a', null, '#1c1c1c', '#f7f7f5', ['#6b6b3a', '#1c1c1c', '#f7f7f5', '#e07b39'], 'hoodie'),
  sporty: look('#9a9a9a', '#1f2d4d', '#9a9a9a', '#f7f7f5', ['#1f2d4d', '#9a9a9a', '#f7f7f5', '#3d7a4f'], 'tee', 'jacket'),
  edgy: look('#9a9a9a', '#1c1c1c', '#3f6fb5', '#1c1c1c', ['#1c1c1c', '#3f6fb5', '#9a9a9a', '#6d1f2f'], 'tee', 'jacket'),
  relaxed: look('#efe6d2', null, '#a9c6e8', '#f7f7f5', ['#efe6d2', '#a9c6e8', '#f7f7f5', '#d8c7a8'], 'knit'),
  smart: look('#f7f7f5', '#4a4a4a', '#9a9a9a', '#6e4b32', ['#4a4a4a', '#f7f7f5', '#9a9a9a', '#6e4b32'], 'tee', 'blazer'),
  cozy: look('#b5562f', null, '#6e4b32', '#6e4b32', ['#b5562f', '#e9c84a', '#6e4b32', '#efe6d2'], 'knit'),
  layered: look('#6b6b3a', '#c19a6b', '#3f6fb5', '#6e4b32', ['#c19a6b', '#6b6b3a', '#3f6fb5', '#efe6d2'], 'knit', 'coat'),
  summery: look('#f7f7f5', null, '#a9c6e8', '#d8c7a8', ['#f7f7f5', '#a9c6e8', '#d8c7a8', '#e9c84a'], 'tee', 'none', 'short'),
};

function look(
  top: string,
  layer: string | null,
  bottom: string,
  shoes: string,
  palette: [string, string, string, string],
  topShape: TopShape,
  layerShape: Layer = layer ? 'jacket' : 'none',
  bottomShape: Bottom = 'long',
): Look {
  return { top, layer, bottom, shoes, palette, topShape, layerShape, bottomShape };
}

/** A look for aesthetics the drawings above don't know (e.g. added to the rules later). */
function fallbackLook(rule: StyleWordRule): Look {
  if (rule.monochrome) return LOOKS.monochrome ?? look('#9a9a9a', null, '#9a9a9a', '#9a9a9a', ['#9a9a9a', '#9a9a9a', '#9a9a9a', '#9a9a9a'], 'tee');
  if (rule.preferNeutrals) return LOOKS.neutral ?? look('#d8c7a8', null, '#6e4b32', '#6e4b32', ['#d8c7a8', '#6e4b32', '#efe6d2', '#9a9a9a'], 'tee');
  return look('#9a9a9a', null, '#1f2d4d', '#f7f7f5', ['#9a9a9a', '#1f2d4d', '#f7f7f5', '#e07b39'], 'tee');
}

const OUTLINE = { stroke: 'currentColor', strokeOpacity: 0.28, strokeWidth: 1, strokeLinejoin: 'round' as const };

const TORSO = 'M48 16 L72 16 L86 36 L79 40 L74 32 L74 52 L46 52 L46 32 L41 40 L34 36 Z';
const COAT = 'M47 15 L73 15 L87 37 L80 41 L75 33 L76 64 L44 64 L45 33 L40 41 L33 37 Z';
const LONG_BOTTOM = 'M46 52 L74 52 L73 82 L63 82 L60 60 L57 82 L47 82 Z';
const SHORT_BOTTOM = 'M46 52 L74 52 L75 66 L62 66 L60 58 L58 66 L45 66 Z';

/** A small, decorative illustration of an aesthetic; the card's text carries the meaning. */
export function AestheticArt({ rule }: { rule: StyleWordRule }) {
  const art = LOOKS[rule.id] ?? fallbackLook(rule);
  const layered = art.layer !== null && art.layerShape !== 'none';
  return (
    <svg viewBox="0 0 120 100" aria-hidden="true" focusable="false">
      {art.topShape === 'hoodie' && <ellipse cx="60" cy="15" rx="10" ry="7" fill={art.top} {...OUTLINE} />}
      <path d={art.bottomShape === 'short' ? SHORT_BOTTOM : LONG_BOTTOM} fill={art.bottom} {...OUTLINE} />
      {layered && art.layerShape === 'coat' && art.layer && <path d={COAT} fill={art.layer} {...OUTLINE} />}
      <path d={TORSO} fill={art.top} {...OUTLINE} />
      {art.topShape === 'knit' && (
        <path d="M46 49 L74 49 M41 38 L35 35 M79 38 L85 35" stroke="currentColor" strokeOpacity={0.25} strokeWidth={1.5} />
      )}
      {art.topShape === 'polo' && <path d="M55 16 L60 24 L65 16" fill="none" {...OUTLINE} strokeOpacity={0.5} />}
      {layered && art.layer && art.layerShape !== 'coat' && (
        <>
          <path d="M48 16 L56 16 L58 52 L46 52 L46 32 L41 40 L34 36 Z" fill={art.layer} {...OUTLINE} />
          <path d="M64 16 L72 16 L86 36 L79 40 L74 32 L74 52 L62 52 Z" fill={art.layer} {...OUTLINE} />
          {art.layerShape === 'blazer' && <path d="M56 16 L60 30 L64 16" fill="none" {...OUTLINE} strokeOpacity={0.5} />}
        </>
      )}
      {layered && art.layerShape === 'coat' && art.layer && (
        <>
          <path d="M47 15 L55 15 L57 64 L44 64 L45 33 L40 41 L33 37 Z" fill={art.layer} {...OUTLINE} />
          <path d="M65 15 L73 15 L87 37 L80 41 L75 33 L76 64 L63 64 Z" fill={art.layer} {...OUTLINE} />
        </>
      )}
      <ellipse cx="52" cy="85" rx="6.5" ry="2.8" fill={art.shoes} {...OUTLINE} />
      <ellipse cx="68" cy="85" rx="6.5" ry="2.8" fill={art.shoes} {...OUTLINE} />
      {art.palette.map((color, i) => (
        <rect key={i} x={8 + i * 26} y={92} width={26} height={6} fill={color} />
      ))}
    </svg>
  );
}
