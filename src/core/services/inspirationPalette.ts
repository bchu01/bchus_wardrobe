/**
 * Palette of inspiration photos (outfit pictures, saved pins, Pinterest screenshots). Pure pixel
 * logic — no DOM, no network — so it runs offline and is unit-tested.
 *
 * Unlike garment photos (colorDetection.detectColors), an inspiration photo is a whole scene, so
 * every pixel counts, except:
 * - App chrome: uniform near-white / near-black bands along the edges (status bar, toolbars, page
 *   margins of a screenshot) are trimmed away first.
 * - A plain near-white or near-black page background: when such pixels dominate the remaining
 *   frame edges, pixels of that kind are ignored (if anything else is left).
 * Remaining pixels are named with colorDetection.classifyLab, so the names match COLOR_SWATCHES.
 */
import type { PaletteColor } from '../models/styleProfile';
import { classifyLab, rgbToLab, type PixelImage } from './colorDetection';

export interface InspirationAnalysisOptions {
  /** At most this many colors are returned. */
  maxColors?: number;
  /** Colors covering less than this fraction of the counted pixels are dropped. */
  minShare?: number;
  /** Pixels are sampled on a grid so that the long edge has at most this many samples. */
  maxSampleEdge?: number;
}

const DEFAULTS: Required<InspirationAnalysisOptions> = { maxColors: 5, minShare: 0.06, maxSampleEdge: 128 };

const ALPHA_CUTOFF = 128;
/** Chroma under which a pixel counts as achromatic for chrome/background detection. */
const CHROME_CHROMA = 10;
const NEAR_WHITE_L = 90;
const NEAR_BLACK_L = 12;
/** A row/column is chrome when at least this share of its samples are chrome of one kind. */
const BAND_FRACTION = 0.9;
/** Never trim more than this fraction of the frame from any one side. */
const MAX_TRIM = 0.35;
/** Share of the frame edge that must be page background before that background is ignored. */
const EDGE_DOMINANCE = 0.6;
/** Ignore the page background only if at least this share of pixels is left. */
const MIN_SUBJECT_FRACTION = 0.05;

type Lab = [number, number, number];
type Chrome = 'white' | 'black' | null;

function chromeKind([l, a, b]: Lab): Chrome {
  if (Math.hypot(a, b) >= CHROME_CHROMA) return null;
  if (l >= NEAR_WHITE_L) return 'white';
  if (l <= NEAR_BLACK_L) return 'black';
  return null;
}

/** Dominant colors of one inspiration photo, largest share first. */
export function analyzeInspirationPixels(image: PixelImage, options: InspirationAnalysisOptions = {}): PaletteColor[] {
  const { maxColors, minShare, maxSampleEdge } = { ...DEFAULTS, ...options };
  const { width, height, data } = image;
  if (width <= 0 || height <= 0 || data.length < width * height * 4) return [];

  // Sample grid; null = transparent.
  const stride = Math.max(1, Math.ceil(Math.max(width, height) / maxSampleEdge));
  const grid: (Lab | null)[][] = [];
  for (let y = 0; y < height; y += stride) {
    const row: (Lab | null)[] = [];
    for (let x = 0; x < width; x += stride) {
      const o = (y * width + x) * 4;
      row.push((data[o + 3] ?? 0) < ALPHA_CUTOFF ? null : rgbToLab(data[o] ?? 0, data[o + 1] ?? 0, data[o + 2] ?? 0));
    }
    grid.push(row);
  }
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  if (rows === 0 || cols === 0) return [];
  const at = (r: number, c: number): Lab | null => grid[r]?.[c] ?? null;

  const isBand = (cells: (Lab | null)[]): boolean => {
    const opaque = cells.filter((c): c is Lab => c !== null);
    if (opaque.length === 0) return true;
    for (const kind of ['white', 'black'] as const) {
      if (opaque.filter((c) => chromeKind(c) === kind).length >= opaque.length * BAND_FRACTION) return true;
    }
    return false;
  };
  const rowCells = (r: number, c0: number, c1: number) => Array.from({ length: c1 - c0 }, (_, i) => at(r, c0 + i));
  const colCells = (c: number, r0: number, r1: number) => Array.from({ length: r1 - r0 }, (_, i) => at(r0 + i, c));

  // 1. Trim uniform chrome bands from each side.
  const maxRowTrim = Math.floor(rows * MAX_TRIM);
  const maxColTrim = Math.floor(cols * MAX_TRIM);
  let top = 0;
  let bottom = rows;
  let left = 0;
  let right = cols;
  while (top < maxRowTrim && isBand(rowCells(top, 0, cols))) top += 1;
  while (rows - bottom < maxRowTrim && bottom - 1 > top && isBand(rowCells(bottom - 1, 0, cols))) bottom -= 1;
  while (left < maxColTrim && isBand(colCells(left, top, bottom))) left += 1;
  while (cols - right < maxColTrim && right - 1 > left && isBand(colCells(right - 1, top, bottom))) right -= 1;

  const pixels: Lab[] = [];
  for (let r = top; r < bottom; r += 1) {
    for (let c = left; c < right; c += 1) {
      const lab = at(r, c);
      if (lab) pixels.push(lab);
    }
  }
  if (pixels.length === 0) return [];

  // 2. A near-white / near-black page background that dominates the remaining edges is ignored.
  const edge: Lab[] = [];
  for (let c = left; c < right; c += 1) {
    for (const r of [top, bottom - 1]) {
      const lab = at(r, c);
      if (lab) edge.push(lab);
    }
  }
  for (let r = top + 1; r < bottom - 1; r += 1) {
    for (const c of [left, right - 1]) {
      const lab = at(r, c);
      if (lab) edge.push(lab);
    }
  }
  let counted = pixels;
  for (const kind of ['white', 'black'] as const) {
    if (edge.length > 0 && edge.filter((lab) => chromeKind(lab) === kind).length >= edge.length * EDGE_DOMINANCE) {
      const subject = pixels.filter((lab) => chromeKind(lab) !== kind);
      if (subject.length >= pixels.length * MIN_SUBJECT_FRACTION) counted = subject;
      break;
    }
  }

  const counts = new Map<string, number>();
  for (const lab of counted) {
    const name = classifyLab(lab);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, share: count / counted.length }))
    .filter((c) => c.share >= minShare)
    .sort((a, b) => b.share - a.share || a.name.localeCompare(b.name))
    .slice(0, maxColors);
}

export interface PaletteOptions {
  maxColors?: number;
  /** Colors whose average share across photos is below this are dropped. */
  minShare?: number;
}

/**
 * Combined palette of all inspiration photos: each photo counts equally, a color's weight is its
 * average share across photos. Returned shares are renormalised to sum to 1, largest first.
 */
export function inspirationPalette(
  photos: readonly { colors: readonly PaletteColor[] }[],
  options: PaletteOptions = {},
): PaletteColor[] {
  const maxColors = options.maxColors ?? 6;
  const minShare = options.minShare ?? 0.04;
  if (photos.length === 0) return [];
  const totals = new Map<string, number>();
  for (const photo of photos) {
    for (const color of photo.colors) {
      if (!(color.share > 0)) continue;
      totals.set(color.name, (totals.get(color.name) ?? 0) + Math.min(1, color.share));
    }
  }
  const kept = [...totals.entries()]
    .map(([name, total]) => ({ name, share: total / photos.length }))
    .filter((c) => c.share >= minShare)
    .sort((a, b) => b.share - a.share || a.name.localeCompare(b.name))
    .slice(0, maxColors);
  const sum = kept.reduce((s, c) => s + c.share, 0);
  return sum > 0 ? kept.map((c) => ({ name: c.name, share: c.share / sum })) : [];
}
