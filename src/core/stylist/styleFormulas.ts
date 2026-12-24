/**
 * "In my style": looks driven by the user's style rather than a prompt. Offline and deterministic
 * for a given random source.
 *
 * With an AI analysis of the style album, each of its outfit formulas ("Relaxed tailoring": knit +
 * wide-leg trousers + loafers) is rebuilt from REAL owned items: owned items the analysis already
 * named (when they still exist), then one owned piece per formula keyword, and the rules stylist
 * fills the remaining slots. Remaining places are filled with ordinary profile-weighted suggestions
 * (the context's profile carries the survey answers, inspiration palette and album analysis).
 * Without an analysis, every look is a profile-weighted suggestion.
 */
import type { ClothingItem, ItemId } from '../models/clothing';
import { slotForItem } from '../models/outfit';
import type { AiOutfitFormula } from '../models/styleProfile';
import type { RandomSource } from '../services/outfitGenerator';
import { suggestOutfits } from './rulesStylist';
import { albumKeywordsMatched, prepareScoring, setKey } from './scoring';
import type { StyleRules, StylistContext } from './types';

export const MY_STYLE_TAG = 'my-style';
const DEFAULT_COUNT = 3;
const MAX_REASONS = 3;

export interface MyStyleLook {
  /** Real wardrobe item ids. */
  itemIds: ItemId[];
  /** The album formula's name ("Relaxed tailoring"), or null for a plain profile-weighted look. */
  title: string | null;
  reasons: string[];
}

export type MyStyleResult = { ok: true; looks: MyStyleLook[]; notes: string[] } | { ok: false; message: string };

/** Up to `count` looks in the user's style. Never returns an id that isn't in the wardrobe. */
export function suggestInMyStyle(
  rules: StyleRules,
  context: StylistContext,
  random: RandomSource = Math.random,
  count = DEFAULT_COUNT,
): MyStyleResult {
  const wardrobe = context.wardrobe;
  if (wardrobe.length === 0) {
    return { ok: false, message: 'Your wardrobe is empty. Add a few pieces and I can style them your way.' };
  }
  const wanted = Math.max(1, Math.round(count));
  const byId = new Map(wardrobe.map((item) => [item.id, item]));
  const prepared = prepareScoring(context, rules);
  const recentKeys = new Set(context.recent.map((ids) => setKey(ids)));
  const looks: MyStyleLook[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  const accept = (look: MyStyleLook): boolean => {
    const ids = look.itemIds.filter((id) => byId.has(id));
    if (ids.length === 0) return false;
    const key = setKey(ids);
    if (seen.has(key)) return false;
    seen.add(key);
    looks.push({ ...look, itemIds: ids });
    return true;
  };

  const formulas = context.profile?.ai?.formulas ?? [];
  const unmatched: string[] = [];
  for (const formula of formulas) {
    if (looks.length >= wanted) break;
    const seeds = formulaPieces(formula, wardrobe, byId, (item) => prepared.info(item).words, random);
    if (seeds.length === 0) {
      unmatched.push(formula.name);
      continue;
    }
    const filled = suggestOutfits(
      rules,
      { prompt: '', anchorItemIds: seeds.map((i) => i.id), excludeItemIds: [], lockedItemIds: [], count: 1 },
      context,
      random,
    );
    const itemIds = filled.ok ? (filled.suggestions[0]?.itemIds ?? seeds.map((i) => i.id)) : seeds.map((i) => i.id);
    const extra = filled.ok ? (filled.suggestions[0]?.reasons ?? []).filter((r) => !r.startsWith('Built around your')) : [];
    const description = formula.description.trim();
    accept({
      itemIds,
      title: formula.name.trim() || 'From your style album',
      reasons: [...(description ? [description] : []), ...extra].slice(0, MAX_REASONS),
    });
  }
  if (unmatched.length > 0) {
    notes.push(
      `None of your pieces fit ${unmatched.length === 1 ? 'the formula' : 'the formulas'} ${unmatched.map((n) => `“${n}”`).join(', ')} yet.`,
    );
  }

  if (looks.length < wanted) {
    const result = suggestOutfits(
      rules,
      { prompt: '', anchorItemIds: [], excludeItemIds: [], lockedItemIds: [], count: Math.min(5, wanted - looks.length + 2) },
      { ...context, recent: [...context.recent, ...looks.map((l) => l.itemIds)] },
      random,
    );
    if (result.ok) {
      for (const suggestion of result.suggestions) {
        if (looks.length >= wanted) break;
        if (recentKeys.has(setKey(suggestion.itemIds))) continue;
        accept({ itemIds: suggestion.itemIds, title: null, reasons: suggestion.reasons.slice(0, MAX_REASONS) });
      }
    } else if (looks.length === 0) {
      return { ok: false, message: result.message };
    }
  }

  if (looks.length === 0) return { ok: false, message: 'I couldn’t put a look together in your style yet. Add a few more pieces.' };
  return { ok: true, looks, notes };
}

/**
 * The owned pieces a formula starts from: named owned items that still exist (one per slot), then
 * for each keyword not yet covered, one matching piece in a free slot (picked with `random`).
 */
export function formulaPieces(
  formula: AiOutfitFormula,
  wardrobe: readonly ClothingItem[],
  byId: ReadonlyMap<ItemId, ClothingItem>,
  wordsOf: (item: ClothingItem) => readonly string[],
  random: RandomSource,
): ClothingItem[] {
  const chosen: ClothingItem[] = [];
  const taken = new Set<string>();
  const add = (item: ClothingItem) => {
    chosen.push(item);
    taken.add(slotForItem(item));
  };
  for (const id of formula.ownedItemIds) {
    const item = byId.get(id);
    if (item && !taken.has(slotForItem(item))) add(item);
  }
  for (const keyword of formula.pieceKeywords) {
    if (chosen.some((item) => albumKeywordsMatched(wordsOf(item), [keyword]).length > 0)) continue;
    const options = wardrobe.filter(
      (item) => !taken.has(slotForItem(item)) && albumKeywordsMatched(wordsOf(item), [keyword]).length > 0,
    );
    if (options.length === 0) continue;
    const pick = options[Math.min(options.length - 1, Math.floor(random() * options.length))];
    if (pick) add(pick);
  }
  return chosen;
}
