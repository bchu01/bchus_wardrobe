import { CATEGORIES, CATEGORY_LABELS, SEASONS, type ClothingItem, type ItemId } from '../models/clothing';
import type { Outfit } from '../models/outfit';

/** One row of a breakdown: how many items have this value, and what share of all items that is. */
export interface BreakdownRow {
  key: string;
  label: string;
  count: number;
  /** Whole-number percentage of all items (0–100). */
  percent: number;
}

export interface ItemUsage {
  item: ClothingItem;
  /** Number of saved outfits that include the item. */
  outfits: number;
}

export interface WardrobeInsights {
  totalItems: number;
  totalOutfits: number;
  /** Single-valued: rows add up to all items. Empty categories are left out. */
  byCategory: BreakdownRow[];
  /**
   * Multi-valued (an item can be several colors / seasons / styles), so rows can add up to more
   * than 100%. Sorted by count. Items with no value are counted in the `missing` row, if any.
   */
  byColor: BreakdownRow[];
  bySeason: BreakdownRow[];
  byStyle: BreakdownRow[];
  /** Items in the most outfits (only items used at least once), most used first. */
  mostUsed: ItemUsage[];
  /** Items not in any saved outfit, newest first. */
  unused: ClothingItem[];
  /** Average pieces per saved outfit (counting only pieces still in the wardrobe); 0 with no outfits. */
  averagePiecesPerOutfit: number;
}

export const MISSING_KEY = '__none__';
const MOST_USED_LIMIT = 5;

/** Share of `total` as a whole-number percentage; 0 when there is nothing to divide by. */
export function percentOf(count: number, total: number): number {
  return total > 0 ? Math.round((count / total) * 100) : 0;
}

const capitalize = (value: string) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);

/**
 * Counts how many items have each value of a multi-valued attribute. Values are compared
 * case-insensitively; the first spelling seen is used as the label.
 */
function breakdown(
  items: readonly ClothingItem[],
  valuesOf: (item: ClothingItem) => readonly string[],
  missingLabel: string,
  order?: readonly string[],
): BreakdownRow[] {
  const counts = new Map<string, { label: string; count: number }>();
  let missing = 0;
  for (const item of items) {
    const values = new Set(valuesOf(item).map((v) => v.trim()).filter(Boolean));
    if (values.size === 0) missing += 1;
    const seen = new Set<string>();
    for (const value of values) {
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = counts.get(key) ?? { label: capitalize(value), count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    }
  }
  const total = items.length;
  const rows = [...counts.entries()].map(([key, { label, count }]) => ({ key, label, count, percent: percentOf(count, total) }));
  rows.sort((a, b) => {
    if (order) return order.indexOf(a.key) - order.indexOf(b.key);
    return b.count - a.count || a.label.localeCompare(b.label);
  });
  if (missing > 0) rows.push({ key: MISSING_KEY, label: missingLabel, count: missing, percent: percentOf(missing, total) });
  return rows;
}

/** Computes wardrobe statistics from the actual items and saved outfits. Pure; safe to call on every change. */
export function computeInsights(items: readonly ClothingItem[], outfits: readonly Outfit[]): WardrobeInsights {
  const total = items.length;
  const owned = new Set<ItemId>(items.map((i) => i.id));

  const byCategory = CATEGORIES.map((category) => {
    const count = items.filter((i) => i.category === category).length;
    return { key: category, label: CATEGORY_LABELS[category], count, percent: percentOf(count, total) };
  }).filter((row) => row.count > 0);

  // Count each outfit once per item, ignoring pieces that no longer exist.
  const usage = new Map<ItemId, number>();
  let piecesInOutfits = 0;
  for (const outfit of outfits) {
    const pieces = new Set(outfit.itemIds.filter((id) => owned.has(id)));
    piecesInOutfits += pieces.size;
    for (const id of pieces) usage.set(id, (usage.get(id) ?? 0) + 1);
  }

  const mostUsed = items
    .map((item) => ({ item, outfits: usage.get(item.id) ?? 0 }))
    .filter((u) => u.outfits > 0)
    .sort((a, b) => b.outfits - a.outfits || a.item.name.localeCompare(b.item.name))
    .slice(0, MOST_USED_LIMIT);

  const unused = items
    .filter((item) => !usage.has(item.id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    totalItems: total,
    totalOutfits: outfits.length,
    byCategory,
    byColor: breakdown(items, (i) => i.colors, 'No color set'),
    bySeason: breakdown(items, (i) => i.seasons, 'No season set', SEASONS),
    byStyle: breakdown(items, (i) => i.styles, 'No style set'),
    mostUsed,
    unused,
    averagePiecesPerOutfit: outfits.length > 0 ? Math.round((piecesInOutfits / outfits.length) * 10) / 10 : 0,
  };
}
