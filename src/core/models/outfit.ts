import { LAYERED_CATEGORIES, type Category, type ClothingItem, type ItemId, type Layer } from './clothing';

export type OutfitId = string;

/**
 * Display/organization order of an outfit's pieces, top to bottom of a body:
 * hat, outer → mid → base layers, belt, bottoms, shoes, then accessories.
 */
export const OUTFIT_SLOTS = ['hat', 'outer', 'mid', 'base', 'belt', 'bottoms', 'shoes', 'accessories', 'other'] as const;
export type OutfitSlot = (typeof OUTFIT_SLOTS)[number];

export const SLOT_LABELS: Record<OutfitSlot, string> = {
  hat: 'Hat',
  outer: 'Outer layer',
  mid: 'Mid layer',
  base: 'Base layer',
  belt: 'Belt',
  bottoms: 'Bottoms',
  shoes: 'Shoes',
  accessories: 'Accessories',
  other: 'Other',
};

export interface Outfit {
  id: OutfitId;
  name: string;
  /** References to owned items, in the order the user arranged them. */
  itemIds: ItemId[];
  tags: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface OutfitDraft {
  name: string;
  itemIds: ItemId[];
  tags: string[];
  notes: string;
}

/**
 * Where an item belongs in an outfit. For layered garments (tops, outerwear, other) an explicit
 * layer wins; otherwise the category decides (outerwear → outer layer, tops → base layer).
 */
export function slotForItem(item: Pick<ClothingItem, 'category' | 'layer'>): OutfitSlot {
  if (item.layer && LAYERED_CATEGORIES.includes(item.category)) return item.layer satisfies Layer;
  const byCategory: Record<Category, OutfitSlot> = {
    hats: 'hat',
    belts: 'belt',
    tops: 'base',
    outerwear: 'outer',
    bottoms: 'bottoms',
    shoes: 'shoes',
    accessories: 'accessories',
    other: 'other',
  };
  return byCategory[item.category];
}

export interface SlotGroup<T> {
  slot: OutfitSlot;
  items: T[];
}

/** Groups items by slot in OUTFIT_SLOTS order, keeping the original order within a slot. Empty slots are omitted. */
export function groupBySlot<T extends Pick<ClothingItem, 'category' | 'layer'>>(items: readonly T[]): SlotGroup<T>[] {
  return OUTFIT_SLOTS.map((slot) => ({ slot, items: items.filter((i) => slotForItem(i) === slot) })).filter(
    (g) => g.items.length > 0,
  );
}

/** Trims, de-duplicates and names a draft before saving. */
export function normalizeOutfitDraft(draft: OutfitDraft): OutfitDraft {
  return {
    name: draft.name.trim() || 'Untitled outfit',
    itemIds: [...new Set(draft.itemIds)],
    tags: [...new Set(draft.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))],
    notes: draft.notes.trim(),
  };
}

/** "Navy look" → "Navy look (copy)", "Navy look (copy)" → "Navy look (copy 2)". */
export function copyName(name: string, existingNames: readonly string[]): string {
  const base = name.replace(/ \(copy(?: \d+)?\)$/, '');
  const taken = new Set(existingNames);
  let candidate = `${base} (copy)`;
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${base} (copy ${n})`;
  return candidate;
}
