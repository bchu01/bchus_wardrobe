import type { ClothingItem, ItemId, Season } from '../models/clothing';
import { slotForItem, type OutfitSlot } from '../models/outfit';

/**
 * Rules-based, offline outfit randomizer. Uses only the items it is given (the user's wardrobe)
 * and takes its random source as a parameter so results are reproducible in tests.
 *
 * Rules:
 * - Core: one top (a base-layer top when available, else any top) + one bottoms.
 * - Optional: mid layer (sometimes), outer layer (likelier when the season filter includes
 *   autumn/winter, rarer for summer-only), shoes (always when owned), and a hat, belt
 *   (only with bottoms) and one accessory, each with a moderate chance.
 * - At most one item per slot. Locked items are always included and take their slot.
 * - Season/style filters: an item matches when it has no values for that facet or shares one.
 * - Soft color harmony: prefer ≤ 2 distinct non-neutral colors; avoid repeating recent results.
 *   Both are preferences — after a few attempts the best candidate is accepted.
 */

export type RandomSource = () => number;

export interface GenerateOptions {
  /** Only use items suited to any of these seasons (items with no seasons always match). */
  seasons?: readonly Season[];
  /** Only use items with any of these styles (items with no styles always match). */
  styles?: readonly string[];
  /** Never use these items (unless locked). */
  excludeIds?: readonly ItemId[];
  /** Always include these items; each takes its slot. */
  lockedIds?: readonly ItemId[];
  /** Item ids of previous results, to avoid producing an identical set. */
  recent?: readonly (readonly ItemId[])[];
}

/** A core piece the look couldn't include, and why. */
export interface MissingPiece {
  category: 'tops' | 'bottoms';
  /** not-owned: nothing of this category in the wardrobe; filtered: owned but none match filters/exclusions. */
  cause: 'not-owned' | 'filtered';
}

export type GenerateResult =
  | {
      ok: true;
      /** Chosen items in slot order (hat → outer → … → accessories). */
      items: ClothingItem[];
      /** Core pieces that couldn't be included (top-only or bottoms-only looks). */
      missing: MissingPiece[];
      /** True when every attempt matched a recent result (small wardrobes). */
      repeated: boolean;
    }
  | { ok: false; reason: 'empty-wardrobe' | 'no-tops-or-bottoms' | 'nothing-matches-filters' };

/** Colors that go with anything. Items without colors are treated as neutral too. */
export const NEUTRAL_COLORS: ReadonlySet<string> = new Set([
  'black',
  'white',
  'cream',
  'grey',
  'gray',
  'navy',
  'beige',
  'khaki',
  'brown',
]);

export const MAX_ATTEMPTS = 12;
const MAX_ACCENT_COLORS = 2;

const CHANCE = {
  mid: { cold: 0.5, normal: 0.3, warm: 0.1 },
  outer: { cold: 0.75, normal: 0.35, warm: 0.1 },
  hat: 0.3,
  belt: 0.4,
  accessory: 0.35,
} as const;

const SLOT_ORDER: readonly OutfitSlot[] = ['hat', 'outer', 'mid', 'base', 'belt', 'bottoms', 'shoes', 'accessories', 'other'];

export function generateOutfit(
  wardrobe: readonly ClothingItem[],
  options: GenerateOptions = {},
  random: RandomSource,
): GenerateResult {
  if (wardrobe.length === 0) return { ok: false, reason: 'empty-wardrobe' };

  const byId = new Map(wardrobe.map((item) => [item.id, item]));
  const locked = [...new Set(options.lockedIds ?? [])].flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
  const lockedIds = new Set(locked.map((i) => i.id));
  const excluded = new Set(options.excludeIds ?? []);
  const seasons = options.seasons ?? [];
  const styles = options.styles ?? [];

  const pool = wardrobe.filter(
    (item) =>
      !lockedIds.has(item.id) &&
      !excluded.has(item.id) &&
      matchesFacet(item.seasons, seasons) &&
      matchesFacet(item.styles, styles),
  );

  const ownsTops = wardrobe.some((i) => i.category === 'tops');
  const ownsBottoms = wardrobe.some((i) => i.category === 'bottoms');
  const hasTop = (items: readonly ClothingItem[]) => items.some((i) => i.category === 'tops' || slotForItem(i) === 'base');
  const hasBottoms = (items: readonly ClothingItem[]) => items.some((i) => i.category === 'bottoms');
  const topAvailable = hasTop(locked) || pool.some((i) => i.category === 'tops');
  const bottomsAvailable = hasBottoms(locked) || pool.some((i) => i.category === 'bottoms');

  if (!topAvailable && !bottomsAvailable && locked.length === 0) {
    if (!ownsTops && !ownsBottoms) return { ok: false, reason: 'no-tops-or-bottoms' };
    return { ok: false, reason: 'nothing-matches-filters' };
  }

  const missing: MissingPiece[] = [];
  if (!topAvailable) missing.push({ category: 'tops', cause: ownsTops ? 'filtered' : 'not-owned' });
  if (!bottomsAvailable) missing.push({ category: 'bottoms', cause: ownsBottoms ? 'filtered' : 'not-owned' });

  const climate = climateOf(seasons);
  const recentKeys = new Set((options.recent ?? []).map(setKey));

  let best: { items: ClothingItem[]; repeated: boolean; clash: number } | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const items = buildCandidate(pool, locked, climate, random);
    const repeated = recentKeys.has(setKey(items.map((i) => i.id)));
    const clash = colorClash(items);
    if (!repeated && clash === 0) {
      best = { items, repeated, clash };
      break;
    }
    if (!best || isBetter({ repeated, clash }, best)) best = { items, repeated, clash };
  }
  // MAX_ATTEMPTS > 0, so best is always set; the guard keeps the types honest.
  if (!best) return { ok: false, reason: 'nothing-matches-filters' };

  return { ok: true, items: sortBySlot(best.items), missing, repeated: best.repeated };
}

/** Number of distinct non-neutral colors beyond what reads as harmonious (0 = fine). */
export function colorClash(items: readonly ClothingItem[]): number {
  const accents = new Set(items.flatMap((i) => i.colors.map((c) => c.toLowerCase()).filter((c) => !NEUTRAL_COLORS.has(c))));
  return Math.max(0, accents.size - MAX_ACCENT_COLORS);
}

function buildCandidate(
  pool: readonly ClothingItem[],
  locked: readonly ClothingItem[],
  climate: Climate,
  random: RandomSource,
): ClothingItem[] {
  const chosen = [...locked];
  const taken = new Set(locked.map(slotForItem));
  const add = (item: ClothingItem | undefined) => {
    if (!item) return;
    chosen.push(item);
    taken.add(slotForItem(item));
  };
  const free = (item: ClothingItem) => !taken.has(slotForItem(item)) && !chosen.includes(item);
  const ofSlot = (slot: OutfitSlot) => pool.filter((i) => slotForItem(i) === slot && free(i));

  // Core top: prefer a base-layer top; fall back to any top (e.g. one marked as a mid layer).
  if (!locked.some((i) => i.category === 'tops' || slotForItem(i) === 'base')) {
    const tops = pool.filter((i) => i.category === 'tops' && free(i));
    const baseTops = tops.filter((i) => slotForItem(i) === 'base');
    add(pick(baseTops.length > 0 ? baseTops : tops, random));
  }
  if (!taken.has('bottoms')) add(pick(ofSlot('bottoms'), random));

  if (chance(CHANCE.mid[climate], random)) add(pick(ofSlot('mid'), random));
  if (chance(CHANCE.outer[climate], random)) add(pick(ofSlot('outer'), random));
  add(pick(ofSlot('shoes'), random));
  if (chance(CHANCE.hat, random)) add(pick(ofSlot('hat'), random));
  if (taken.has('bottoms') && chance(CHANCE.belt, random)) add(pick(ofSlot('belt'), random));
  if (chance(CHANCE.accessory, random)) add(pick(ofSlot('accessories'), random));

  return chosen;
}

type Climate = 'cold' | 'normal' | 'warm';

function climateOf(seasons: readonly Season[]): Climate {
  if (seasons.includes('autumn') || seasons.includes('winter')) return 'cold';
  if (seasons.includes('summer')) return 'warm';
  return 'normal';
}

function matchesFacet<T extends string>(values: readonly T[], filter: readonly T[]): boolean {
  return filter.length === 0 || values.length === 0 || values.some((v) => filter.includes(v));
}

function pick<T>(values: readonly T[], random: RandomSource): T | undefined {
  if (values.length === 0) return undefined;
  const index = Math.min(values.length - 1, Math.max(0, Math.floor(random() * values.length)));
  return values[index];
}

function chance(probability: number, random: RandomSource): boolean {
  return random() < probability;
}

function setKey(ids: readonly ItemId[]): string {
  return [...new Set(ids)].sort().join('\u0000');
}

function isBetter(a: { repeated: boolean; clash: number }, b: { repeated: boolean; clash: number }): boolean {
  if (a.repeated !== b.repeated) return !a.repeated;
  return a.clash < b.clash;
}

function sortBySlot(items: readonly ClothingItem[]): ClothingItem[] {
  return [...items].sort((a, b) => SLOT_ORDER.indexOf(slotForItem(a)) - SLOT_ORDER.indexOf(slotForItem(b)));
}
