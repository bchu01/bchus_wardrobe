/**
 * "This or that" for the style survey: pairs of contrasting looks (neutral vs colorful, relaxed vs
 * smart…) built by the rules stylist from the user's REAL wardrobe. The user's picks are stored as
 * ordinary 👍/👎 stylist feedback, so the existing learning applies. Deterministic for a given
 * random source.
 */
import type { ClothingItem, ItemId } from '../models/clothing';
import type { RandomSource } from '../services/outfitGenerator';
import { suggestOutfits } from './rulesStylist';
import { setKey } from './scoring';
import type { StyleRules, StylistContext } from './types';

/** Contrasting style-word prompts (style word ids from the rules), in the order they're tried. */
export const CONTRAST_PAIRS: readonly (readonly [string, string])[] = [
  ['neutral', 'colorful'],
  ['relaxed', 'smart'],
  ['minimalist', 'layered'],
  ['classic', 'streetwear'],
  ['monochrome', 'colorful'],
  ['sporty', 'preppy'],
];

export const MAX_THIS_OR_THAT = 5;
/** Fewer usable pairs than this and the step is skipped (the wardrobe is too small to contrast). */
export const MIN_THIS_OR_THAT = 2;
/** Wardrobes smaller than this skip the step without trying. */
export const MIN_ITEMS_FOR_THIS_OR_THAT = 5;

export interface ThisOrThatLook {
  /** Style word id the look was built for. */
  styleWordId: string;
  label: string;
  itemIds: ItemId[];
}

export interface ThisOrThatPair {
  id: string;
  a: ThisOrThatLook;
  b: ThisOrThatLook;
}

export function buildThisOrThat(
  rules: StyleRules,
  wardrobe: readonly ClothingItem[],
  random: RandomSource = Math.random,
): ThisOrThatPair[] {
  if (wardrobe.length < MIN_ITEMS_FOR_THIS_OR_THAT) return [];
  if (!wardrobe.some((i) => i.category === 'tops') || !wardrobe.some((i) => i.category === 'bottoms')) return [];
  const context: StylistContext = { wardrobe, savedOutfits: [], feedback: [], recent: [] };
  const used = new Set<string>();
  const shown: ItemId[][] = [];
  const pairs: ThisOrThatPair[] = [];

  const look = (styleWordId: string): ThisOrThatLook | null => {
    const rule = rules.styleWords.find((s) => s.id === styleWordId);
    if (!rule) return null;
    // The style word's id is one of its own keywords in the shipped rules; fall back to the first keyword.
    const prompt = rule.keywords.includes(rule.id) ? rule.id : (rule.keywords[0] ?? rule.id);
    const result = suggestOutfits(
      rules,
      { prompt, anchorItemIds: [], excludeItemIds: [], lockedItemIds: [], count: 3 },
      { ...context, recent: shown },
      random,
    );
    if (!result.ok) return null;
    const suggestion = result.suggestions.find((s) => s.itemIds.length > 1 && !used.has(setKey(s.itemIds)));
    return suggestion ? { styleWordId, label: rule.label, itemIds: suggestion.itemIds } : null;
  };

  for (const [first, second] of CONTRAST_PAIRS) {
    if (pairs.length >= MAX_THIS_OR_THAT) break;
    const a = look(first);
    if (!a) continue;
    const b = look(second);
    if (!b) continue;
    const aSet = new Set(a.itemIds);
    const different = b.itemIds.filter((id) => !aSet.has(id)).length + a.itemIds.filter((id) => !b.itemIds.includes(id)).length;
    if (different < 2) continue;
    used.add(setKey(a.itemIds));
    used.add(setKey(b.itemIds));
    shown.push(a.itemIds, b.itemIds);
    pairs.push({ id: `${first}-${second}`, a, b });
  }
  return pairs.length >= MIN_THIS_OR_THAT ? pairs : [];
}

/** Prompt stored with the survey's 👍/👎 feedback. */
export function thisOrThatPrompt(pair: ThisOrThatPair): string {
  return `Style survey: ${pair.a.label.toLowerCase()} or ${pair.b.label.toLowerCase()}`;
}
