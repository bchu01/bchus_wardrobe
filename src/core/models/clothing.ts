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

export interface StoredImage {
  id: ImageId;
  /** The photo as imported. Always preserved, so background removal can be redone or undone. */
  original: Blob;
  /**
   * Transparent PNG with the background removed and cropped to the garment, or null/absent when
   * not applied (older records have no field). Shown instead of the original when present.
   */
  cutout?: Blob | null;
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
