/**
 * "Pieces to buy next": which missing staples would unlock the most new outfits with what the
 * user already owns. Pure, deterministic and offline; all styling knowledge comes from the style
 * rules (color harmony, formality) and the staples list (src/core/stylist/rules/staples.json).
 *
 * Counting rules
 * - A "core outfit" is a top + bottoms (+ shoes). A core category the user owns nothing in is left
 *   out of the combination instead of blocking it (so with no shoes, a new top is counted against
 *   your bottoms), and a combination needs at least two pieces.
 * - A combination is valid when its colors don't clash (no avoid pair, accents ≤ maxAccentColors),
 *   the formality spread between pieces is ≤ 1, and the pieces share a season (no seasons = all).
 * - Core staples (tops, bottoms, shoes): the staple is added as a virtual item and every valid
 *   combination that includes it is new, since you don't own it yet.
 * - Add-on staples (outerwear, belts, hats, accessories, other): counted as the outfits you can
 *   already make that stay valid with the piece added. For ranking only, that count is multiplied
 *   by the catalog's addOnWeight, because finishing existing outfits is worth less than unlocking
 *   new ones; the number shown is not scaled.
 *
 * Caps (to stay fast on big wardrobes): each core category is sampled down to CORE_CAP pieces for
 * core staples, and ADD_ON_CAP pieces when enumerating existing outfits for add-ons. Samples are
 * evenly spaced over the items sorted by creation date then id, so they're deterministic, and
 * counts from a sample are scaled back up to an estimate for the whole category.
 */
import { CATEGORY_LABELS, type Category, type ClothingItem, type ItemId, type Season } from '../models/clothing';
import type { Outfit } from '../models/outfit';
import type { Staple, StapleCatalog } from '../stylist/rules/staples';
import { canonicalColor, colorHarmony, containsPhrase, itemFormality, stem, tokenize } from '../stylist/scoring';
import type { Formality, StyleRules } from '../stylist/types';

export const CORE_CATEGORIES = ['tops', 'bottoms', 'shoes'] as const satisfies readonly Category[];
type CoreCategory = (typeof CORE_CATEGORIES)[number];

/** Max pieces per core category when counting a new core staple (≤ 1,600 combinations). */
export const CORE_CAP = 40;
/** Max pieces per core category when enumerating existing outfits for add-ons (≤ 5,832). */
export const ADD_ON_CAP = 18;
const DEFAULT_LIMIT = 6;
/** In the first pass at most this many suggestions share a category, so the list isn't all tees. */
const PER_CATEGORY = 2;
const PAIRS_WITH = 4;

export interface GapSuggestion {
  staple: Staple;
  /** New outfits the staple unlocks (an estimate when a category was sampled). */
  newOutfits: number;
  /** Up to four owned items it combines best with. */
  pairsWith: ClothingItem[];
  reason: string;
}

export interface WardrobeGaps {
  /** Core categories (tops, bottoms, shoes) the user owns nothing in; empty for an empty wardrobe. */
  emptyCategories: Category[];
  suggestions: GapSuggestion[];
}

export interface WardrobeGapOptions {
  /** How many suggestions to return (default 6). */
  limit?: number;
}

interface Piece {
  item: ClothingItem;
  colors: string[];
  formality: Formality;
  seasons: readonly Season[];
  /** Stemmed words from the name, tags and notes ("|" between fields). */
  words: string[];
}

interface Sample {
  pieces: Piece[];
  /** Full size ÷ sample size (1 when not sampled). */
  scale: number;
}

const isCore = (category: Category): category is CoreCategory => (CORE_CATEGORIES as readonly Category[]).includes(category);

function textWords(item: ClothingItem): string[] {
  return [item.name, ...item.tags, item.notes].flatMap((field) => [...tokenize(field).map(stem), '|']);
}

function matchesKeyword(words: readonly string[], keyword: string): boolean {
  return containsPhrase(words, tokenize(keyword).map(stem));
}

function byAge(a: ClothingItem, b: ClothingItem): number {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

/** Evenly spaced, deterministic sample of at most `cap` pieces. */
function sample(pieces: readonly Piece[], cap: number): Sample {
  if (pieces.length <= cap) return { pieces: [...pieces], scale: 1 };
  const sorted = [...pieces].sort((a, b) => byAge(a.item, b.item));
  const picked = Array.from({ length: cap }, (_, i) => sorted[Math.floor((i * sorted.length) / cap)]).filter(
    (p): p is Piece => p !== undefined,
  );
  return { pieces: picked, scale: sorted.length / picked.length };
}

/** Every combination taking one piece from each list. */
function product(lists: readonly (readonly Piece[])[]): Piece[][] {
  let combos: Piece[][] = [[]];
  for (const list of lists) {
    const next: Piece[][] = [];
    for (const combo of combos) for (const piece of list) next.push([...combo, piece]);
    combos = next;
  }
  return combos;
}

/** Builds the validity check, memoising color harmony by the set of colors involved. */
function validator(rules: StyleRules): (pieces: readonly Piece[]) => boolean {
  const harmonyCache = new Map<string, boolean>();
  const maxAccent = rules.harmony.maxAccentColors;
  return (pieces) => {
    let min = 3;
    let max = 0;
    for (const p of pieces) {
      min = Math.min(min, p.formality);
      max = Math.max(max, p.formality);
    }
    if (max - min > 1) return false;

    let common: Season[] | null = null;
    for (const p of pieces) {
      if (p.seasons.length === 0) continue;
      common = common === null ? [...p.seasons] : common.filter((s) => p.seasons.includes(s));
      if (common.length === 0) return false;
    }

    const key = [...new Set(pieces.flatMap((p) => p.colors))].sort().join('|');
    let ok = harmonyCache.get(key);
    if (ok === undefined) {
      const harmony = colorHarmony(
        pieces.map((p) => p.item),
        rules,
        maxAccent,
      );
      ok = harmony.relation !== 'clashing' && harmony.accents.length <= maxAccent;
      harmonyCache.set(key, ok);
    }
    return ok;
  };
}

function toPiece(item: ClothingItem, rules: StyleRules): Piece {
  return {
    item,
    colors: [...new Set(item.colors.map((c) => canonicalColor(rules, c)).filter((c) => c))],
    formality: itemFormality(item, rules),
    seasons: item.seasons,
    words: textWords(item),
  };
}

function virtualPiece(staple: Staple): Piece {
  const color = staple.colors[0] ?? '';
  const item: ClothingItem = {
    id: `staple:${staple.id}`,
    name: staple.label,
    category: staple.category,
    layer: null,
    colors: color ? [color] : [],
    seasons: [...staple.seasons],
    styles: [...staple.styles],
    tags: [],
    notes: '',
    imageId: '',
    createdAt: '',
    updatedAt: '',
  };
  return { item, colors: item.colors, formality: staple.formality, seasons: staple.seasons, words: [] };
}

/**
 * True when the user already owns the staple: an item in its category that
 * - names it (a staple keyword in its name/tags/notes) and shares one of its colors, or
 * - is a generic piece (names no staple of that category at all) of a shared color with
 *   formality within ±1. A "white tee" therefore doesn't count as a white oxford shirt.
 */
function ownsStaple(staple: Staple, owned: readonly Piece[], categoryKeywords: readonly string[]): boolean {
  return owned.some((piece) => {
    if (!piece.colors.some((c) => staple.colors.includes(c))) return false;
    if (staple.keywords.some((k) => matchesKeyword(piece.words, k))) return true;
    const generic = !categoryKeywords.some((k) => matchesKeyword(piece.words, k));
    return generic && Math.abs(piece.formality - staple.formality) <= 1;
  });
}

const ONE_OF: Record<CoreCategory, string> = {
  tops: 'your one top',
  bottoms: 'your one pair of bottoms',
  shoes: 'your one pair of shoes',
};

function slotPhrase(category: CoreCategory, matched: number, total: number): string {
  if (total === 1) return ONE_OF[category];
  const label = CATEGORY_LABELS[category].toLowerCase();
  if (matched >= total) return total === 2 ? `both of your ${label}` : `all ${total} of your ${label}`;
  return `${matched} of your ${total} ${label}`;
}

function joinPhrases(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1] ?? ''}`;
}

interface Counted {
  staple: Staple;
  index: number;
  newOutfits: number;
  rank: number;
  fillsEmpty: boolean;
  /** How many counted combinations each owned item appeared in. */
  uses: Map<ItemId, number>;
  reason: string;
}

/**
 * Finds the staples that would unlock the most new outfits. Returns at most `limit` suggestions
 * (default 6), best first; staples you already own and staples that unlock nothing are left out.
 */
export function findWardrobeGaps(
  items: readonly ClothingItem[],
  savedOutfits: readonly Outfit[],
  rules: StyleRules,
  catalog: StapleCatalog,
  options: WardrobeGapOptions = {},
): WardrobeGaps {
  if (items.length === 0) return { emptyCategories: [], suggestions: [] };
  const limit = Math.max(0, Math.floor(options.limit ?? DEFAULT_LIMIT));

  const pieces = items.map((item) => toPiece(item, rules));
  const byCategory = new Map<Category, Piece[]>();
  for (const piece of pieces) {
    const list = byCategory.get(piece.item.category) ?? [];
    list.push(piece);
    byCategory.set(piece.item.category, list);
  }
  const ownedIn = (category: Category): Piece[] => byCategory.get(category) ?? [];
  const emptyCategories: Category[] = CORE_CATEGORIES.filter((c) => ownedIn(c).length === 0);

  const savedUses = new Map<ItemId, number>();
  for (const outfit of savedOutfits) for (const id of new Set(outfit.itemIds)) savedUses.set(id, (savedUses.get(id) ?? 0) + 1);

  const isValid = validator(rules);
  const keywordsByCategory = new Map<Category, string[]>();
  for (const staple of catalog.staples) {
    keywordsByCategory.set(staple.category, [...(keywordsByCategory.get(staple.category) ?? []), ...staple.keywords]);
  }

  // Existing valid core outfits, enumerated once for all add-on staples.
  const addOnSlots = CORE_CATEGORIES.filter((c) => ownedIn(c).length > 0).map((c) => ({ category: c, ...sample(ownedIn(c), ADD_ON_CAP) }));
  const addOnScale = addOnSlots.reduce((s, slot) => s * slot.scale, 1);
  const existingOutfits = addOnSlots.length >= 2 ? product(addOnSlots.map((s) => s.pieces)).filter((combo) => isValid(combo)) : [];
  const existingTotal = Math.round(existingOutfits.length * addOnScale);

  const counted: Counted[] = [];
  catalog.staples.forEach((staple, index) => {
    if (ownsStaple(staple, ownedIn(staple.category), keywordsByCategory.get(staple.category) ?? [])) return;
    const virtual = virtualPiece(staple);
    const uses = new Map<ItemId, number>();
    const use = (combo: readonly Piece[]) => {
      for (const piece of combo) uses.set(piece.item.id, (uses.get(piece.item.id) ?? 0) + 1);
    };

    if (isCore(staple.category)) {
      const slots = CORE_CATEGORIES.filter((c) => c !== staple.category && ownedIn(c).length > 0).map((c) => ({
        category: c,
        ...sample(ownedIn(c), CORE_CAP),
      }));
      if (slots.length === 0) return;
      let count = 0;
      for (const combo of product(slots.map((s) => s.pieces))) {
        if (!isValid([virtual, ...combo])) continue;
        count += 1;
        use(combo);
      }
      const newOutfits = Math.round(count * slots.reduce((s, slot) => s * slot.scale, 1));
      if (newOutfits === 0) return;
      const phrases = slots.map((slot) => {
        const matched = slot.pieces.filter((p) => uses.has(p.item.id)).length;
        const total = ownedIn(slot.category).length;
        return slotPhrase(slot.category, Math.min(total, Math.round(matched * slot.scale)), total);
      });
      counted.push({
        staple,
        index,
        newOutfits,
        rank: newOutfits,
        fillsEmpty: emptyCategories.includes(staple.category),
        uses,
        reason: `Goes with ${joinPhrases(phrases)}`,
      });
      return;
    }

    let count = 0;
    for (const combo of existingOutfits) {
      if (!isValid([virtual, ...combo])) continue;
      count += 1;
      use(combo);
    }
    const newOutfits = Math.round(count * addOnScale);
    if (newOutfits === 0) return;
    counted.push({
      staple,
      index,
      newOutfits,
      rank: newOutfits * catalog.addOnWeight,
      fillsEmpty: false,
      uses,
      reason:
        existingTotal <= 1
          ? 'Finishes the outfit you can already make'
          : newOutfits >= existingTotal
            ? `Finishes all ${existingTotal} outfits you can already make`
            : `Finishes ${newOutfits} of the ${existingTotal} outfits you can already make`,
    });
  });

  counted.sort((a, b) => Number(b.fillsEmpty) - Number(a.fillsEmpty) || b.rank - a.rank || a.index - b.index);

  // First pass: at most PER_CATEGORY per category; then fill any remaining places in rank order.
  const chosen: Counted[] = [];
  const perCategory = new Map<Category, number>();
  for (const c of counted) {
    if (chosen.length >= limit) break;
    const n = perCategory.get(c.staple.category) ?? 0;
    if (n >= PER_CATEGORY) continue;
    perCategory.set(c.staple.category, n + 1);
    chosen.push(c);
  }
  for (const c of counted) {
    if (chosen.length >= limit) break;
    if (!chosen.includes(c)) chosen.push(c);
  }
  chosen.sort((a, b) => counted.indexOf(a) - counted.indexOf(b));

  const order = new Map(items.map((item, i) => [item.id, i]));
  const itemById = new Map(items.map((item) => [item.id, item]));
  const suggestions = chosen.map((c): GapSuggestion => {
    const ranked = [...c.uses.entries()]
      .map(([id, n]) => ({ item: itemById.get(id), n }))
      .filter((x): x is { item: ClothingItem; n: number } => x.item !== undefined)
      .sort(
        (a, b) =>
          b.n - a.n ||
          (savedUses.get(b.item.id) ?? 0) - (savedUses.get(a.item.id) ?? 0) ||
          (order.get(a.item.id) ?? 0) - (order.get(b.item.id) ?? 0),
      );
    // Prefer one piece per category first, so the preview shows what it goes with across the outfit.
    const pairsWith: ClothingItem[] = [];
    const seenCategories = new Set<Category>();
    for (const { item } of ranked) {
      if (pairsWith.length >= PAIRS_WITH) break;
      if (seenCategories.has(item.category)) continue;
      seenCategories.add(item.category);
      pairsWith.push(item);
    }
    for (const { item } of ranked) {
      if (pairsWith.length >= PAIRS_WITH) break;
      if (!pairsWith.includes(item)) pairsWith.push(item);
    }
    return { staple: c.staple, newOutfits: c.newOutfits, pairsWith, reason: c.reason };
  });

  return { emptyCategories, suggestions };
}
