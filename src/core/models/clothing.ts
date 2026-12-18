/**
 * Domain model for wardrobe items.
 * Metadata (ClothingItem) is stored separately from image blobs (StoredImage)
 * so the grid can load lightweight records without pulling full-size photos.
 */

export const CATEGORIES = ['tops', 'bottoms', 'outerwear', 'shoes', 'accessories', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];

export const LAYERS = ['base', 'mid', 'outer'] as const;
export type Layer = (typeof LAYERS)[number];

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

/** Suggested values; users may also enter their own. */
export const SUGGESTED_COLORS = [
  'black',
  'white',
  'grey',
  'navy',
  'blue',
  'beige',
  'brown',
  'green',
  'red',
  'pink',
  'yellow',
  'purple',
] as const;

export const SUGGESTED_STYLES = ['casual', 'smart', 'formal', 'sport', 'lounge', 'outdoor'] as const;

export const CATEGORY_LABELS: Record<Category, string> = {
  tops: 'Tops',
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
  /** The photo as imported. Preserved for future non-destructive edits (crop etc.). */
  original: Blob;
  /** Small JPEG used in grids. */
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
    tops: 'Top',
    bottoms: 'Bottoms',
    outerwear: 'Jacket',
    shoes: 'Shoes',
    accessories: 'Accessory',
    other: 'Item',
  };
  const base = singular[draft.category];
  return color ? `${color[0]?.toUpperCase()}${color.slice(1)} ${base.toLowerCase()}` : base;
}
