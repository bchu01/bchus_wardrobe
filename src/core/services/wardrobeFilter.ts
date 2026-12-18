import { CATEGORY_LABELS, SEASONS, type Category, type ClothingItem, type Season } from '../models/clothing';

/**
 * Filter semantics: within one facet values are OR-ed (red OR blue);
 * different facets are AND-ed (tops AND red AND summer). Text search matches
 * name, category, colors, styles, tags and notes, all words required.
 */
export interface WardrobeFilter {
  query: string;
  category: Category | null;
  colors: string[];
  seasons: Season[];
  styles: string[];
}

export const EMPTY_FILTER: WardrobeFilter = { query: '', category: null, colors: [], seasons: [], styles: [] };

export function filterItems(items: readonly ClothingItem[], filter: WardrobeFilter): ClothingItem[] {
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    if (filter.category && item.category !== filter.category) return false;
    if (!matchesAny(item.colors, filter.colors)) return false;
    if (!matchesAny(item.seasons, filter.seasons)) return false;
    if (!matchesAny(item.styles, filter.styles)) return false;
    if (words.length === 0) return true;
    const haystack = searchText(item);
    return words.every((word) => haystack.includes(word));
  });
}

/** Number of active non-text, non-category refinements (for the "Filters" badge). */
export function countRefinements(filter: WardrobeFilter): number {
  return filter.colors.length + filter.seasons.length + filter.styles.length;
}

export function isFilterActive(filter: WardrobeFilter): boolean {
  return filter.query.trim() !== '' || filter.category !== null || countRefinements(filter) > 0;
}

export interface FacetValues {
  colors: string[];
  seasons: Season[];
  styles: string[];
}

/** The attribute values actually used in the wardrobe, so filters never offer dead options. */
export function collectFacets(items: readonly ClothingItem[]): FacetValues {
  const colors = new Set<string>();
  const seasons = new Set<Season>();
  const styles = new Set<string>();
  for (const item of items) {
    item.colors.forEach((c) => colors.add(c));
    item.seasons.forEach((s) => seasons.add(s));
    item.styles.forEach((s) => styles.add(s));
  }
  return {
    colors: [...colors].sort(),
    seasons: SEASONS.filter((s) => seasons.has(s)),
    styles: [...styles].sort(),
  };
}

export function countByCategory(items: readonly ClothingItem[]): Partial<Record<Category, number>> {
  const counts: Partial<Record<Category, number>> = {};
  for (const item of items) counts[item.category] = (counts[item.category] ?? 0) + 1;
  return counts;
}

function matchesAny<T>(values: readonly T[], wanted: readonly T[]): boolean {
  return wanted.length === 0 || wanted.some((w) => values.includes(w));
}

function searchText(item: ClothingItem): string {
  return [item.name, CATEGORY_LABELS[item.category], ...item.colors, ...item.styles, ...item.tags, item.notes]
    .join(' ')
    .toLowerCase();
}
