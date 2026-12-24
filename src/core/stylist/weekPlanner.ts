/**
 * "Plan my week": fills days with distinct styled looks from the user's REAL wardrobe.
 *
 * Pure and synchronous. Each day is styled with the rules stylist (suggestOutfits), which already
 * honours the day's prompt and the user's feedback/ratings; this module only chooses among its
 * candidates so the week has variety. Days already planned (`fixed`) count toward variety.
 *
 * Variety is enforced in strictness levels. Each day starts at the strictest level and steps down
 * only when nothing fits, so small wardrobes still get a full week (with a single note saying so):
 *   0. per-item caps (tops/bottoms ≤ 2, other pieces ≤ 4), no same top/bottoms on adjacent days, no identical looks
 *   1. as 0, but adjacent-day repeats allowed
 *   2. caps loosened (tops/bottoms ≤ 3, other pieces ≤ 5), adjacent-day repeats allowed
 *   3. no caps, looks must still be distinct
 *   4. anything the stylist suggests (identical looks allowed)
 * Deterministic for a given random source.
 */
import type { ClothingItem, ItemId } from '../models/clothing';
import { addDaysToKey, fullDayLabel, isDateKey, type DateKey } from '../models/plan';
import type { RandomSource } from '../services/outfitGenerator';
import { suggestOutfits } from './rulesStylist';
import { setKey } from './scoring';
import type { StyleRules, StylistContext, Suggestion } from './types';

export interface WeekDayRequest {
  date: DateKey;
  /** May be '' (an everyday look). */
  prompt: string;
}

export interface PlannedDay {
  date: DateKey;
  itemIds: ItemId[];
  reasons: string[];
}

/** A day already planned or kept by the user; counts toward the week's variety. */
export interface FixedDay {
  date: DateKey;
  itemIds: ItemId[];
}

export type WeekPlanResult =
  | { ok: true; days: PlannedDay[]; notes: string[] }
  | { ok: false; message: string };

/** Candidates requested from the stylist per day (its maximum). */
const CANDIDATES_PER_DAY = 5;

/** Core pieces people notice repeating. */
const CORE_CATEGORIES: ReadonlySet<string> = new Set(['tops', 'bottoms']);

interface VarietyLevel {
  /** Max uses per week of one top/bottoms, or null for no cap. */
  coreCap: number | null;
  /** Max uses per week of any other piece (shoes, outerwear, belts, accessories…), or null for no cap. */
  otherCap: number | null;
  /** Forbid the same top or bottoms on adjacent days. */
  noAdjacentCore: boolean;
  /** Forbid an identical look twice in the week. */
  distinct: boolean;
}

export const VARIETY_LEVELS: readonly VarietyLevel[] = [
  { coreCap: 2, otherCap: 4, noAdjacentCore: true, distinct: true },
  { coreCap: 2, otherCap: 4, noAdjacentCore: false, distinct: true },
  { coreCap: 3, otherCap: 5, noAdjacentCore: false, distinct: true },
  { coreCap: null, otherCap: null, noAdjacentCore: false, distinct: true },
  { coreCap: null, otherCap: null, noAdjacentCore: false, distinct: false },
];

export const SMALL_WARDROBE_NOTE = 'Your wardrobe is small, so some pieces repeat.';

/** Plans each requested day in order, returning days in request order. */
export function planWeek(
  rules: StyleRules,
  days: readonly WeekDayRequest[],
  context: StylistContext,
  options: { fixed?: readonly FixedDay[]; random?: RandomSource } = {},
): WeekPlanResult {
  const precheck = wardrobeProblem(context.wardrobe);
  if (precheck) return { ok: false, message: precheck };
  const badDate = [...days.map((d) => d.date), ...(options.fixed ?? []).map((f) => f.date)].find((d) => !isDateKey(d));
  if (badDate !== undefined) return { ok: false, message: `Not a valid date: ${badDate}` };

  const random = options.random ?? Math.random;
  const byId = new Map(context.wardrobe.map((item) => [item.id, item]));
  const requestedDates = new Set(days.map((d) => d.date));
  // Fixed days on a date being re-planned are superseded by the new plan.
  const assigned: FixedDay[] = (options.fixed ?? [])
    .filter((f) => !requestedDates.has(f.date))
    .map((f) => ({ date: f.date, itemIds: f.itemIds.filter((id) => byId.has(id)) }))
    .filter((f) => f.itemIds.length > 0);

  const planned: PlannedDay[] = [];
  const notes: string[] = [];
  let relaxed = false;
  let lastMessage = '';

  for (const day of days) {
    const pick = pickForDay(rules, day, assigned, [], context, byId, random);
    if (!pick.ok) {
      lastMessage = pick.message;
      notes.push(`No look for ${fullDayLabel(day.date)}: ${pick.message}`);
      continue;
    }
    if (pick.level > 0) relaxed = true;
    const plannedDay: PlannedDay = { date: day.date, itemIds: pick.suggestion.itemIds, reasons: pick.suggestion.reasons };
    planned.push(plannedDay);
    assigned.push({ date: day.date, itemIds: plannedDay.itemIds });
  }

  if (days.length > 0 && planned.length === 0) {
    return { ok: false, message: lastMessage || 'I couldn’t plan any of these days. Try broader prompts.' };
  }
  if (relaxed) notes.unshift(SMALL_WARDROBE_NOTE);
  return { ok: true, days: planned, notes };
}

/**
 * A new look for one day: never one of the `exclude` sets, and varied against `others` (the rest of the
 * week). Returns null when no different look exists.
 */
export function restyleDay(
  rules: StyleRules,
  day: WeekDayRequest,
  others: readonly FixedDay[],
  context: StylistContext,
  options: { exclude?: readonly (readonly ItemId[])[]; random?: RandomSource } = {},
): PlannedDay | null {
  if (wardrobeProblem(context.wardrobe) || !isDateKey(day.date)) return null;
  const byId = new Map(context.wardrobe.map((item) => [item.id, item]));
  const week = others
    .filter((o) => o.date !== day.date && isDateKey(o.date))
    .map((o) => ({ date: o.date, itemIds: o.itemIds.filter((id) => byId.has(id)) }))
    .filter((o) => o.itemIds.length > 0);
  const pick = pickForDay(rules, day, week, options.exclude ?? [], context, byId, options.random ?? Math.random);
  if (!pick.ok) return null;
  return { date: day.date, itemIds: pick.suggestion.itemIds, reasons: pick.suggestion.reasons };
}

// ---------------------------------------------------------------- Internals ----

function wardrobeProblem(wardrobe: readonly ClothingItem[]): string | null {
  if (wardrobe.length === 0) return 'Your wardrobe is empty. Add a few pieces and I can plan your week.';
  if (!wardrobe.some((i) => i.category === 'tops' || i.category === 'bottoms')) {
    return 'Add some tops or bottoms first: I build looks around them.';
  }
  return null;
}

type DayPick = { ok: true; suggestion: Suggestion; level: number } | { ok: false; message: string };

/**
 * Tries each variety level in turn. Pieces that break the level's rules are excluded up front (so the stylist
 * builds around fresh pieces); caps and distinctness are then re-checked on the returned candidates.
 */
function pickForDay(
  rules: StyleRules,
  day: WeekDayRequest,
  week: readonly FixedDay[],
  exclude: readonly (readonly ItemId[])[],
  context: StylistContext,
  byId: ReadonlyMap<ItemId, ClothingItem>,
  random: RandomSource,
): DayPick {
  const uses = new Map<ItemId, number>();
  for (const d of week) for (const id of new Set(d.itemIds)) uses.set(id, (uses.get(id) ?? 0) + 1);
  const neighbours = new Set([addDaysToKey(day.date, -1), addDaysToKey(day.date, 1)]);
  const adjacentIds = new Set(week.filter((d) => neighbours.has(d.date)).flatMap((d) => d.itemIds));
  const weekKeys = new Set(week.map((d) => setKey(d.itemIds)));
  const excludedKeys = new Set(exclude.map((ids) => setKey(ids)));
  const recent = [...context.recent, ...week.map((d) => d.itemIds), ...exclude];
  const dayContext: StylistContext = { ...context, recent };
  const ownsTops = context.wardrobe.some((i) => i.category === 'tops');
  const ownsBottoms = context.wardrobe.some((i) => i.category === 'bottoms');

  const isCore = (id: ItemId) => {
    const item = byId.get(id);
    return item !== undefined && CORE_CATEGORIES.has(item.category);
  };
  const overCap = (id: ItemId, level: VarietyLevel) => {
    const cap = isCore(id) ? level.coreCap : level.otherCap;
    return cap !== null && (uses.get(id) ?? 0) >= cap;
  };

  let message = 'I couldn’t put a look together for this day. Try a broader request.';
  for (const [index, level] of VARIETY_LEVELS.entries()) {
    const excludedSet = new Set(
      context.wardrobe
        .filter((i) => overCap(i.id, level) || (level.noAdjacentCore && CORE_CATEGORIES.has(i.category) && adjacentIds.has(i.id)))
        .map((i) => i.id),
    );
    // Skip a level that would strip every top or every pair of bottoms the user owns.
    const leftTops = context.wardrobe.some((i) => i.category === 'tops' && !excludedSet.has(i.id));
    const leftBottoms = context.wardrobe.some((i) => i.category === 'bottoms' && !excludedSet.has(i.id));
    if ((ownsTops && !leftTops) || (ownsBottoms && !leftBottoms)) continue;
    // Optional pieces (belts, hats, outerwear…) can simply be left out, but shoes are excluded only while
    // another pair remains; otherwise the candidate check below decides.
    const shoesLeft = context.wardrobe.some((i) => i.category === 'shoes' && !excludedSet.has(i.id));
    const excludeItemIds = context.wardrobe
      .filter((i) => excludedSet.has(i.id) && (i.category !== 'shoes' || shoesLeft))
      .map((i) => i.id);

    const result = suggestOutfits(
      rules,
      { prompt: day.prompt, anchorItemIds: [], excludeItemIds, lockedItemIds: [], count: CANDIDATES_PER_DAY },
      dayContext,
      random,
    );
    if (!result.ok) {
      message = result.message;
      continue;
    }
    const candidate = result.suggestions.find((s) => {
      if (s.itemIds.length === 0 || !s.itemIds.every((id) => byId.has(id))) return false;
      const key = setKey(s.itemIds);
      if (excludedKeys.has(key)) return false;
      if (level.distinct && weekKeys.has(key)) return false;
      return s.itemIds.every((id) => !overCap(id, level));
    });
    if (candidate) return { ok: true, suggestion: candidate, level: index };
  }
  return { ok: false, message };
}
