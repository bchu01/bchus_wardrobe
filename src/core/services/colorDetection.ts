/**
 * Detects the main colors of a garment photo and names them with our canonical swatch names
 * (COLOR_SWATCHES). Pure pixel logic — no DOM, no network — so it runs offline and is unit-tested.
 *
 * Method: sample pixels on a coarse grid; skip transparent pixels (cutouts / traced outlines). For
 * fully opaque photos, look only at the central region and ignore pixels matching the background
 * estimated from the border, so the wall or floor does not become a "color". Each sampled pixel is
 * converted to CIELAB and classified: low-chroma pixels become black / grey / white by lightness,
 * everything else goes to the nearest swatch. Colors below a minimum share are dropped as noise.
 */
import { COLOR_SWATCHES } from '../models/clothing';

export interface PixelImage {
  data: Uint8ClampedArray | readonly number[];
  width: number;
  height: number;
}

export interface DetectedColor {
  /** Canonical color name (a COLOR_SWATCHES key). */
  name: string;
  /** Fraction (0–1) of the counted garment pixels. */
  share: number;
}

export interface ColorDetectionOptions {
  /** At most this many colors are returned. */
  maxColors?: number;
  /** Colors covering less than this fraction of the garment are dropped. */
  minShare?: number;
  /** Pixels are sampled on a grid so that the long edge has at most this many samples. */
  maxSampleEdge?: number;
  /** For opaque photos: fraction of each side ignored around the edges (0.2 → central 60%). */
  centerMargin?: number;
}

const DEFAULTS: Required<ColorDetectionOptions> = {
  maxColors: 3,
  minShare: 0.12,
  maxSampleEdge: 96,
  centerMargin: 0.2,
};

/** Images with at least this fraction of transparent pixels are treated as cutouts. */
const TRANSPARENT_IMAGE_FRACTION = 0.01;
/** Alpha below this is treated as transparent. */
const ALPHA_CUTOFF = 128;
/** Border agreement needed to trust the border color as a background. */
const MIN_BORDER_AGREEMENT = 0.6;
/** Lab distance under which a pixel counts as the background. */
const BACKGROUND_DELTA_E = 12;
/** If fewer than this fraction of central pixels differ from the border, the garment fills the photo. */
const MIN_SUBJECT_FRACTION = 0.05;
/** Chroma under which a pixel is treated as a neutral (black / grey / white). */
const NEUTRAL_CHROMA = 7;
const BLACK_MAX_L = 25;
const WHITE_MIN_L = 88;
/** Lightness is weighted down in matching so shadows and highlights don't change the hue family. */
const LIGHTNESS_WEIGHT = 0.6;

type Lab = [number, number, number];

/** sRGB channel (0–255) → linear light. */
const LINEAR = Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

const SWATCH_LABS: readonly { name: string; lab: Lab }[] = Object.entries(COLOR_SWATCHES).map(([name, hex]) => ({
  name,
  lab: hexToLab(hex),
}));

export function detectColors(image: PixelImage, options: ColorDetectionOptions = {}): DetectedColor[] {
  const { maxColors, minShare, maxSampleEdge, centerMargin } = { ...DEFAULTS, ...options };
  const { width, height, data } = image;
  if (width <= 0 || height <= 0 || data.length < width * height * 4) return [];

  const stride = Math.max(1, Math.ceil(Math.max(width, height) / maxSampleEdge));
  const alphaAt = (x: number, y: number) => data[(y * width + x) * 4 + 3] ?? 0;
  const labAt = (x: number, y: number): Lab => {
    const o = (y * width + x) * 4;
    return rgbToLab(data[o] ?? 0, data[o + 1] ?? 0, data[o + 2] ?? 0);
  };

  // Transparent pixels present → a cutout: count every opaque pixel.
  let samples = 0;
  let transparent = 0;
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      samples += 1;
      if (alphaAt(x, y) < ALPHA_CUTOFF) transparent += 1;
    }
  }
  const isCutout = transparent / samples >= TRANSPARENT_IMAGE_FRACTION;

  let garment: Lab[] = [];
  if (isCutout) {
    for (let y = 0; y < height; y += stride) {
      for (let x = 0; x < width; x += stride) {
        if (alphaAt(x, y) >= ALPHA_CUTOFF) garment.push(labAt(x, y));
      }
    }
  } else {
    const x0 = Math.floor(width * centerMargin);
    const x1 = Math.max(x0 + 1, Math.ceil(width * (1 - centerMargin)));
    const y0 = Math.floor(height * centerMargin);
    const y1 = Math.max(y0 + 1, Math.ceil(height * (1 - centerMargin)));
    const central: Lab[] = [];
    for (let y = y0; y < y1; y += stride) {
      for (let x = x0; x < x1; x += stride) central.push(labAt(x, y));
    }
    garment = central;

    const background = estimateBackground(width, height, stride, labAt);
    if (background) {
      const subject = central.filter((lab) => distance(lab, background) > BACKGROUND_DELTA_E);
      // Only drop the background if something is left: a garment filling the photo matches its own border.
      if (subject.length >= central.length * MIN_SUBJECT_FRACTION) garment = subject;
    }
  }
  if (garment.length === 0) return [];

  const counts = new Map<string, number>();
  for (const lab of garment) {
    const name = classifyLab(lab);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, share: count / garment.length }))
    .filter((c) => c.share >= minShare)
    .sort((a, b) => b.share - a.share || a.name.localeCompare(b.name))
    .slice(0, maxColors);
}

/** Existing colors first, then detected ones not already present. */
export function mergeDetectedColors(existing: readonly string[], detected: readonly string[]): string[] {
  return [...existing, ...detected.filter((c) => !existing.includes(c))];
}

/** Canonical swatch name for one CIELAB color. */
export function classifyLab([l, a, b]: Lab): string {
  const chroma = Math.hypot(a, b);
  if (chroma < NEUTRAL_CHROMA) {
    if (l < BLACK_MAX_L) return 'black';
    if (l >= WHITE_MIN_L) return 'white';
    return 'grey';
  }
  let best = 'grey';
  let bestDistance = Infinity;
  for (const swatch of SWATCH_LABS) {
    const dl = (l - swatch.lab[0]) * LIGHTNESS_WEIGHT;
    const da = a - swatch.lab[1];
    const db = b - swatch.lab[2];
    const d = dl * dl + da * da + db * db;
    if (d < bestDistance) {
      bestDistance = d;
      best = swatch.name;
    }
  }
  return best;
}

/** Canonical swatch name for an sRGB color (0–255 channels). */
export function classifyRgb(r: number, g: number, b: number): string {
  return classifyLab(rgbToLab(r, g, b));
}

/** Median border color in Lab, or null when the border is too varied to be a plain background. */
function estimateBackground(
  width: number,
  height: number,
  stride: number,
  labAt: (x: number, y: number) => Lab,
): Lab | null {
  const border: Lab[] = [];
  for (let x = 0; x < width; x += stride) {
    border.push(labAt(x, 0), labAt(x, height - 1));
  }
  for (let y = stride; y < height - 1; y += stride) {
    border.push(labAt(0, y), labAt(width - 1, y));
  }
  if (border.length === 0) return null;
  const median: Lab = [median1(border.map((c) => c[0])), median1(border.map((c) => c[1])), median1(border.map((c) => c[2]))];
  const agreeing = border.filter((c) => distance(c, median) <= BACKGROUND_DELTA_E).length;
  return agreeing / border.length >= MIN_BORDER_AGREEMENT ? median : null;
}

function median1(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function distance(p: Lab, q: Lab): number {
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

function hexToLab(hex: string): Lab {
  const value = Number.parseInt(hex.slice(1), 16);
  return rgbToLab((value >> 16) & 255, (value >> 8) & 255, value & 255);
}

/** sRGB (0–255) → CIELAB (D65). */
export function rgbToLab(r: number, g: number, b: number): Lab {
  const lr = LINEAR[clampByte(r)] ?? 0;
  const lg = LINEAR[clampByte(g)] ?? 0;
  const lb = LINEAR[clampByte(b)] ?? 0;
  const x = (lr * 0.4124564 + lg * 0.3575761 + lb * 0.1804375) / 0.95047;
  const y = lr * 0.2126729 + lg * 0.7151522 + lb * 0.072175;
  const z = (lr * 0.0193339 + lg * 0.119192 + lb * 0.9503041) / 1.08883;
  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function labF(t: number): number {
  return t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
}

function clampByte(v: number): number {
  return Math.min(255, Math.max(0, Math.round(v)));
}
