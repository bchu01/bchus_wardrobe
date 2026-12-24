/**
 * "Pieces to buy next" in the user's style. Pure and offline: it only reads the stored result of
 * the last style-album analysis and the user's "My style" profile.
 *
 * - albumShoppingList: the analysis' shopping suggestions that still make sense — ones whose
 *   category + color the user now owns are dropped, and "pairs with" keeps only items that still exist.
 * - rerankGapsForProfile: nudges the built-in staples towards the profile's colors and album keywords
 *   (and away from avoided colors). With no profile it returns the list unchanged.
 */
import { CATEGORIES, type Category, type ClothingItem } from '../models/clothing';
import type { AiShoppingSuggestion, AiStyleAnalysis } from '../models/styleProfile';
import { albumKeywordsMatched, canonicalColor, profileColorAffinity, stem, tokenize, type PreparedProfile } from '../stylist/scoring';
import type { StyleRules } from '../stylist/types';
import type { GapSuggestion } from './wardrobeGaps';

const PAIRS_WITH = 4;
/** How many places a staple that fully matches the profile can move up. */
const PROFILE_BOOST_PLACES = 2;
/** How many places a staple only in avoided colors moves down. */
const AVOID_DROP_PLACES = 3;

export interface AlbumShoppingItem {
  suggestion: AiShoppingSuggestion;
  /** The suggestion's category when it is a known wardrobe category. */
  category: Category | null;
  /** Canonical color, or null when the analysis gave none. */
  color: string | null;
  /** Owned items (that still exist) it pairs with, at most four. */
  pairsWith: ClothingItem[];
}

const isCategory = (value: string): value is Category => (CATEGORIES as readonly string[]).includes(value);

/** The album's shopping suggestions, minus ones the user already owns (same category and color). */
export function albumShoppingList(
  ai: AiStyleAnalysis | null,
  wardrobe: readonly ClothingItem[],
  rules: StyleRules,
): AlbumShoppingItem[] {
  if (!ai) return [];
  const byId = new Map(wardrobe.map((item) => [item.id, item]));
  const ownedColors = new Map<Category, Set<string>>();
  for (const item of wardrobe) {
    const set = ownedColors.get(item.category) ?? new Set<string>();
    for (const color of item.colors) set.add(canonicalColor(rules, color));
    ownedColors.set(item.category, set);
  }
  return ai.shoppingList.flatMap((suggestion): AlbumShoppingItem[] => {
    const raw = suggestion.category.toLowerCase().trim();
    const category = isCategory(raw) ? raw : null;
    const color = suggestion.color ? canonicalColor(rules, suggestion.color) || null : null;
    if (category && color && ownedColors.get(category)?.has(color)) return [];
    const pairsWith = [...new Set(suggestion.pairsWithItemIds)]
      .flatMap((id) => {
        const item = byId.get(id);
        return item ? [item] : [];
      })
      .slice(0, PAIRS_WITH);
    return [{ suggestion, category, color, pairsWith }];
  });
}

/** 0–1: how well a staple fits the profile's colors and album keywords; -1 when only in avoided colors. */
function stapleAffinity(gap: GapSuggestion, profile: PreparedProfile): number {
  const { staple } = gap;
  if (staple.colors.length > 0 && staple.colors.every((c) => profile.avoid.has(c))) return -1;
  const color = Math.max(0, ...staple.colors.map((c) => profileColorAffinity(profile, c)));
  const words = [staple.label, ...staple.keywords].flatMap((text) => [...tokenize(text).map(stem), '|']);
  const keyword = albumKeywordsMatched(words, profile.albumKeywords).length > 0 ? 1 : 0;
  return Math.min(1, 0.6 * color + 0.6 * keyword);
}

/**
 * Re-ranks staples (already best first) to favor the profile: each moves up by up to
 * PROFILE_BOOST_PLACES by affinity, staples only in avoided colors move down. Stable and deterministic.
 */
export function rerankGapsForProfile(gaps: readonly GapSuggestion[], profile: PreparedProfile | null): GapSuggestion[] {
  if (!profile) return [...gaps];
  return gaps
    .map((gap, index) => {
      const affinity = stapleAffinity(gap, profile);
      const position = affinity < 0 ? index + AVOID_DROP_PLACES : index - affinity * PROFILE_BOOST_PLACES;
      return { gap, index, position };
    })
    .sort((a, b) => a.position - b.position || a.index - b.index)
    .map((x) => x.gap);
}
