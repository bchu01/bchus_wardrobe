/**
 * Domain model for wardrobe items.
 * Metadata (ClothingItem) is stored separately from image blobs (StoredImage)
 * so the grid can load lightweight records without pulling full-size photos.
 */

/** Display order: hat first, belt between tops and bottoms. Adding a category needs no DB migration (not an index change). */
export const CATEGORIES = ['hats', 'tops', 'belts', 'bottoms', 'outerwear', 'shoes', 'accessories', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];

export const LAYERS = ['base', 'mid', 'outer'] as const;
export type Layer = (typeof LAYERS)[number];

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

/** Suggested colors with display swatches; users may also add their own color names. */
export const COLOR_SWATCHES = {
  black: '#1c1c1c',
  white: '#f7f7f5',
  cream: '#efe6d2',
  grey: '#9a9a9a',
  navy: '#1f2d4d',
  blue: '#3f6fb5',
  'light blue': '#a9c6e8',
  beige: '#d8c7a8',
  khaki: '#b7a77a',
  brown: '#6e4b32',
  olive: '#6b6b3a',
  green: '#3d7a4f',
  burgundy: '#6d1f2f',
  red: '#c0392b',
  pink: '#e8a1b6',
  orange: '#e07b39',
  yellow: '#e9c84a',
  purple: '#6f4a8e',
} as const;

export const SUGGESTED_COLORS = Object.keys(COLOR_SWATCHES) as (keyof typeof COLOR_SWATCHES)[];

/** A CSS color for a color name: our swatch for known names, else the name itself if it's a valid CSS color. */
export function swatchFor(color: string, isCssColor: (value: string) => boolean = () => false): string | null {
  const known = (COLOR_SWATCHES as Record<string, string>)[color];
  if (known) return known;
  const compact = color.replace(/\s+/g, '');
  return isCssColor(compact) ? compact : null;
}

/** Categories where the base/mid/outer layer choice is meaningful. */
export const LAYERED_CATEGORIES: readonly Category[] = ['tops', 'outerwear', 'other'];

export const SUGGESTED_STYLES = ['casual', 'smart', 'formal', 'sport', 'lounge', 'outdoor'] as const;

export const CATEGORY_LABELS: Record<Category, string> = {
  hats: 'Hats',
  tops: 'Tops',
  belts: 'Belts',
  bottoms: 'Bottoms',
  outerwear: 'Outerwear',
  shoes: 'Shoes',
  accessories: 'Accessories',
  other: 'Other',
};

export const LAYER_LABELS: Record<Layer, string> = {
  base: 'Base layer',
  mid: 'Mid layer',
  outer: 'Outer layer',
};

export type ItemId = string;
export type ImageId = string;

export interface ClothingItem {
  id: ItemId;
  name: string;
  category: Category;
  layer: Layer | null;
  colors: string[];
  seasons: Season[];
  styles: string[];
  tags: string[];
  notes: string;
  imageId: ImageId;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
}

/** A manual crop, as fractions (0–1) of the original photo's width and height (after EXIF rotation). */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Smallest crop side, as a fraction of the photo, so a crop can't collapse to nothing. */
export const MIN_CROP_FRACTION = 0.05;

/** Clamps a crop into the photo and enforces a minimum size. Returns null when it covers the whole photo. */
export function normalizeCrop(crop: CropRect | null | undefined): CropRect | null {
  if (!crop) return null;
  const finite = (n: number, fallback: number) => (Number.isFinite(n) ? n : fallback);
  const width = Math.min(1, Math.max(MIN_CROP_FRACTION, finite(crop.width, 1)));
  const height = Math.min(1, Math.max(MIN_CROP_FRACTION, finite(crop.height, 1)));
  const x = Math.min(1 - width, Math.max(0, finite(crop.x, 0)));
  const y = Math.min(1 - height, Math.max(0, finite(crop.y, 0)));
  const full = x < 0.001 && y < 0.001 && width > 0.999 && height > 0.999;
  return full ? null : { x, y, width, height };
}

/** Converts a fractional crop into whole pixels inside a (width × height) image, at least 1×1. */
export function cropToPixels(crop: CropRect, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const x = Math.min(width - 1, Math.max(0, Math.round(crop.x * width)));
  const y = Math.min(height - 1, Math.max(0, Math.round(crop.y * height)));
  return {
    x,
    y,
    width: Math.max(1, Math.min(width - x, Math.round(crop.width * width))),
    height: Math.max(1, Math.min(height - y, Math.round(crop.height * height))),
  };
}

/** A point on a traced outline, as fractions (0–1) of the original photo (after EXIF rotation). */
export interface OutlinePoint {
  x: number;
  y: number;
}

/**
 * How the user cropped a photo: a box crop, a traced outline, or neither (whole photo).
 * At most one is set; a traced outline wins if both are given.
 */
export interface PhotoEdit {
  crop: CropRect | null;
  outline: OutlinePoint[] | null;
  /** Areas painted away with the eraser, applied after the crop/trace and background removal. */
  erase: EraseStroke[] | null;
}

/**
 * One eraser stroke: a brushed path that becomes transparent. Points are fractions (0–1) of the
 * original photo (after EXIF rotation); a single point is a dab. `size` is the brush diameter as a
 * fraction of the original photo's shorter side.
 */
export interface EraseStroke {
  points: OutlinePoint[];
  size: number;
}

/** Limits that keep stored erasing (and backups) small. Extra strokes/points are dropped or thinned. */
export const MAX_ERASE_STROKES = 200;
export const MAX_ERASE_STROKE_POINTS = 500;
export const MIN_ERASE_SIZE = 0.002;
export const MAX_ERASE_SIZE = 0.5;
/** Points closer than this (photo fraction) to the previous kept point are dropped. */
const ERASE_MIN_POINT_DISTANCE = 0.002;

/**
 * Cleans eraser strokes: clamps points into the photo, drops non-finite values and empty strokes,
 * thins dense points, clamps the brush size and keeps at most MAX_ERASE_STROKES strokes (the first ones).
 * Returns null when nothing is left to erase.
 */
export function normalizeErase(strokes: readonly EraseStroke[] | null | undefined): EraseStroke[] | null {
  if (!strokes) return null;
  const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
  const clean: EraseStroke[] = [];
  for (const stroke of strokes) {
    if (clean.length >= MAX_ERASE_STROKES) break;
    if (!Number.isFinite(stroke.size) || stroke.size <= 0) continue;
    const size = Math.min(MAX_ERASE_SIZE, Math.max(MIN_ERASE_SIZE, stroke.size));
    let points: OutlinePoint[] = [];
    let end: OutlinePoint | null = null;
    for (const p of stroke.points) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      end = { x: clamp01(p.x), y: clamp01(p.y) };
      const last = points[points.length - 1];
      if (!last || Math.hypot(end.x - last.x, end.y - last.y) >= ERASE_MIN_POINT_DISTANCE) points.push(end);
    }
    // Always keep where the stroke ended, even if it was close to the previous kept point.
    if (end && points[points.length - 1] !== end && points.length > 0) points.push(end);
    if (points.length > MAX_ERASE_STROKE_POINTS) {
      const kept = points;
      const stride = (kept.length - 1) / (MAX_ERASE_STROKE_POINTS - 1);
      points = Array.from({ length: MAX_ERASE_STROKE_POINTS }, (_, i) => kept[Math.round(i * stride)]).filter(
        (p): p is OutlinePoint => p !== undefined,
      );
    }
    if (points.length > 0) clean.push({ points, size });
  }
  return clean.length > 0 ? clean : null;
}

/** A traced outline needs at least a triangle; more points than this are thinned out. */
export const MIN_OUTLINE_POINTS = 3;
export const MAX_OUTLINE_POINTS = 600;
/** Smallest traced area, as a fraction of the photo, so a stray tap isn't treated as a crop. */
export const MIN_OUTLINE_AREA = 0.002;

/** Area enclosed by a closed polygon (shoelace formula), in photo fractions. */
export function polygonArea(points: readonly OutlinePoint[]): number {
  let twice = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length] ?? p;
    twice += p.x * q.y - q.x * p.y;
  });
  return Math.abs(twice) / 2;
}

/**
 * Clamps a traced outline into the photo and thins it to at most MAX_OUTLINE_POINTS.
 * Returns null when it is missing or too small to be a deliberate trace.
 */
export function normalizeOutline(points: readonly OutlinePoint[] | null | undefined): OutlinePoint[] | null {
  if (!points) return null;
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  let clean = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).map((p) => ({ x: clamp(p.x), y: clamp(p.y) }));
  if (clean.length > MAX_OUTLINE_POINTS) {
    const stride = clean.length / MAX_OUTLINE_POINTS;
    clean = Array.from({ length: MAX_OUTLINE_POINTS }, (_, i) => clean[Math.floor(i * stride)]).filter(
      (p): p is OutlinePoint => p !== undefined,
    );
  }
  if (clean.length < MIN_OUTLINE_POINTS || polygonArea(clean) < MIN_OUTLINE_AREA) return null;
  return clean;
}

/** The smallest rectangle containing the outline. */
export function outlineBounds(points: readonly OutlinePoint[]): CropRect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export interface StoredImage {
  id: ImageId;
  /** The photo as imported. Always preserved, so background removal can be redone or undone. */
  original: Blob;
  /**
   * Transparent PNG with the background removed and cropped to the garment, or null/absent when
   * not applied (older records have no field). Shown instead of the original when present.
   */
  cutout?: Blob | null;
  /** Manual crop applied before background removal / thumbnails; null/absent = whole photo. */
  crop?: CropRect | null;
  /** Traced (freehand) outline; everything outside it becomes transparent. Replaces background removal. */
  outline?: OutlinePoint[] | null;
  /**
   * The cropped photo, stored only when cropped without a cutout: JPEG for a box crop, transparent
   * PNG for a traced outline or when anything was erased (even without a crop). Shown instead of the original.
   */
  cropped?: Blob | null;
  /**
   * Eraser strokes, re-applied from the original on every reprocess (after crop/trace and background
   * removal); null/absent = nothing erased. The erased result lives in `cutout` or `cropped`.
   */
  erase?: EraseStroke[] | null;
  /** Small image used in grids: PNG when a cutout exists (keeps transparency), else JPEG. */
  thumbnail: Blob;
  width: number;
  height: number;
  createdAt: string;
}

/** Fields the user supplies when creating an item. */
export interface ClothingItemDraft {
  name: string;
  category: Category;
  layer: Layer | null;
  colors: string[];
  seasons: Season[];
  styles: string[];
  tags: string[];
  notes: string;
}

export function isCategory(value: string): value is Category {
  return (CATEGORIES as readonly string[]).includes(value);
}

/** Splits free text like "linen, summer , Work" into normalized, de-duplicated tags. */
export function parseTags(input: string): string[] {
  const seen = new Set<string>();
  for (const raw of input.split(',')) {
    const tag = raw.trim().toLowerCase();
    if (tag) seen.add(tag);
  }
  return [...seen];
}

/** Trims and normalizes a draft before it is saved. */
export function normalizeDraft(draft: ClothingItemDraft): ClothingItemDraft {
  const unique = (values: string[]) => [...new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean))];
  return {
    ...draft,
    // Layer only applies to garments that are actually worn in layers.
    layer: LAYERED_CATEGORIES.includes(draft.category) ? draft.layer : null,
    name: draft.name.trim() || defaultItemName(draft),
    colors: unique(draft.colors),
    seasons: [...new Set(draft.seasons)],
    styles: unique(draft.styles),
    tags: unique(draft.tags),
    notes: draft.notes.trim(),
  };
}

function defaultItemName(draft: ClothingItemDraft): string {
  const color = draft.colors[0]?.trim();
  const singular: Record<Category, string> = {
    hats: 'Hat',
    tops: 'Top',
    belts: 'Belt',
    bottoms: 'Bottoms',
    outerwear: 'Jacket',
    shoes: 'Shoes',
    accessories: 'Accessory',
    other: 'Item',
  };
  const base = singular[draft.category];
  return color ? `${color[0]?.toUpperCase()}${color.slice(1)} ${base.toLowerCase()}` : base;
}

/** The image to show at full size: cutout, else manual crop, else the original. */
export function displayBlob(image: Pick<StoredImage, 'original' | 'cutout' | 'cropped'>): Blob {
  return image.cutout ?? image.cropped ?? image.original;
}

/** True when the displayed image has a transparent background (auto cutout, traced outline or erased areas). */
export function hasTransparentDisplay(image: Pick<StoredImage, 'cutout' | 'cropped' | 'outline' | 'erase'>): boolean {
  return Boolean(image.cutout) || Boolean((image.outline || (image.erase && image.erase.length > 0)) && image.cropped);
}
