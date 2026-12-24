import { describe, expect, it } from 'vitest';
import type { Category, ClothingItem, ItemId } from '../src/core/models/clothing';
import { addDaysToKey, type DateKey } from '../src/core/models/plan';
import { setKey } from '../src/core/stylist/scoring';
import {
  planWeek,
  restyleDay,
  SMALL_WARDROBE_NOTE,
  type FixedDay,
  type PlannedDay,
  type WeekDayRequest,
  type WeekPlanResult,
} from '../src/core/stylist/weekPlanner';
import { makeItem } from './fixtures';
import { fixtureRules, fixtureWardrobe, makeContext, seeded } from './stylistFixtures';

const rules = fixtureRules();
const START: DateKey = '2026-12-28';

function week(prompts: readonly string[] = Array.from({ length: 7 }, () => '')): WeekDayRequest[] {
  return prompts.map((prompt, i) => ({ date: addDaysToKey(START, i), prompt }));
}

function okDays(result: WeekPlanResult): { days: PlannedDay[]; notes: string[] } {
  if (!result.ok) throw new Error(`Expected ok plan, got: ${result.message}`);
  return result;
}

/** A medium wardrobe with enough tops/bottoms for a strict week. */
function mediumWardrobe() {
  const make = (name: string, category: Category, colors: string[], styles: string[] = ['casual']) =>
    makeItem({ name, category, colors, styles });
  const base = fixtureWardrobe().list;
  const extra = [
    make('Black tee', 'tops', ['black']),
    make('Grey tee', 'tops', ['grey']),
    make('Navy polo', 'tops', ['navy']),
    make('Cream knit', 'tops', ['cream']),
    make('Black jeans', 'bottoms', ['black']),
    make('Navy chinos', 'bottoms', ['navy'], ['smart']),
    make('Grey joggers', 'bottoms', ['grey'], ['lounge']),
    make('Black boots', 'shoes', ['black']),
  ];
  return [...base, ...extra];
}

function categoryOf(wardrobe: readonly ClothingItem[]) {
  const map = new Map(wardrobe.map((i) => [i.id, i.category]));
  return (id: ItemId) => map.get(id);
}

function countUses(days: readonly { itemIds: readonly ItemId[] }[]) {
  const counts = new Map<ItemId, number>();
  for (const d of days) for (const id of d.itemIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}

describe('planWeek', () => {
  const wardrobe = mediumWardrobe();
  const ids = new Set(wardrobe.map((i) => i.id));
  const category = categoryOf(wardrobe);

  it('plans 7 distinct days in order with real ids', () => {
    const { days, notes } = okDays(planWeek(rules, week(), makeContext(wardrobe), { random: seeded(1) }));
    expect(days.map((d) => d.date)).toEqual(week().map((d) => d.date));
    for (const d of days) expect(d.itemIds.every((id) => ids.has(id))).toBe(true);
    expect(new Set(days.map((d) => setKey(d.itemIds))).size).toBe(7);
    expect(notes).not.toContain(SMALL_WARDROBE_NOTE);
  });

  it('caps per-item uses and avoids the same top/bottoms on adjacent days', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { days } = okDays(planWeek(rules, week(), makeContext(wardrobe), { random: seeded(seed) }));
      for (const [id, count] of countUses(days)) {
        const cat = category(id);
        expect(count).toBeLessThanOrEqual(cat === 'tops' || cat === 'bottoms' ? 2 : 4);
      }
      for (let i = 1; i < days.length; i += 1) {
        const prev = new Set(days[i - 1]?.itemIds ?? []);
        const shared = (days[i]?.itemIds ?? []).filter((id) => prev.has(id));
        expect(shared.filter((id) => category(id) === 'tops' || category(id) === 'bottoms')).toEqual([]);
      }
    }
  });

  it('respects fixed days and counts them toward variety', () => {
    const tee = wardrobe.find((i) => i.name === 'White tee');
    const jeans = wardrobe.find((i) => i.name === 'Blue jeans');
    const sneakers = wardrobe.find((i) => i.name === 'White sneakers');
    if (!tee || !jeans || !sneakers) throw new Error('fixture missing');
    const fixedLook = [tee.id, jeans.id, sneakers.id];
    const fixed: FixedDay[] = [
      { date: addDaysToKey(START, 0), itemIds: fixedLook },
      { date: addDaysToKey(START, 1), itemIds: [tee.id, jeans.id] },
    ];
    const requests = week().slice(2);
    const { days } = okDays(planWeek(rules, requests, makeContext(wardrobe), { fixed, random: seeded(5) }));
    expect(days.map((d) => d.date)).toEqual(requests.map((r) => r.date));
    const all = [...fixed, ...days];
    // Tee and jeans are already used twice: never again this week.
    expect(days.some((d) => d.itemIds.includes(tee.id) || d.itemIds.includes(jeans.id))).toBe(false);
    expect(new Set(all.map((d) => setKey(d.itemIds))).size).toBe(all.length);
  });

  it('flows each day’s prompt through: dinner is smarter than lounge', () => {
    const { days } = okDays(
      planWeek(rules, week(['dinner', '', '', '', '', '', '']), makeContext(wardrobe), { random: seeded(2) }),
    );
    const dinner = days[0];
    if (!dinner) throw new Error('missing dinner day');
    const hoodie = wardrobe.find((i) => i.name === 'Grey hoodie');
    expect(dinner.itemIds).not.toContain(hoodie?.id);
    const smartIds = new Set(wardrobe.filter((i) => i.styles.includes('smart')).map((i) => i.id));
    expect(dinner.itemIds.some((id) => smartIds.has(id))).toBe(true);
  });

  it('relaxes for a small wardrobe with a single note', () => {
    const { list } = fixtureWardrobe();
    const { days, notes } = okDays(planWeek(rules, week(), makeContext(list), { random: seeded(3) }));
    expect(days).toHaveLength(7);
    expect(notes.filter((n) => n === SMALL_WARDROBE_NOTE)).toHaveLength(1);
  });

  it('still fills the week from a tiny wardrobe (repeats allowed)', () => {
    const tiny = [makeItem({ name: 'Tee', category: 'tops' }), makeItem({ name: 'Jeans', category: 'bottoms' })];
    const { days, notes } = okDays(planWeek(rules, week(), makeContext(tiny), { random: seeded(3) }));
    expect(days).toHaveLength(7);
    expect(notes).toContain(SMALL_WARDROBE_NOTE);
  });

  it('is deterministic with a seeded random source', () => {
    const a = planWeek(rules, week(['', 'dinner', '', 'hike', '', '', '']), makeContext(wardrobe), { random: seeded(9) });
    const b = planWeek(rules, week(['', 'dinner', '', 'hike', '', '', '']), makeContext(wardrobe), { random: seeded(9) });
    expect(a).toEqual(b);
  });

  it('fails kindly on an empty wardrobe or one without tops/bottoms', () => {
    const empty = planWeek(rules, week(), makeContext([]));
    expect(empty.ok).toBe(false);
    const shoesOnly = planWeek(rules, week(), makeContext([makeItem({ category: 'shoes' })]));
    expect(shoesOnly).toEqual({ ok: false, message: 'Add some tops or bottoms first: I build looks around them.' });
  });

  it('returns an empty plan for no days', () => {
    expect(planWeek(rules, [], makeContext(wardrobe))).toEqual({ ok: true, days: [], notes: [] });
  });

  it('ignores unknown ids in fixed days', () => {
    const fixed: FixedDay[] = [{ date: addDaysToKey(START, -1), itemIds: ['ghost'] }];
    const { days } = okDays(planWeek(rules, week(), makeContext(wardrobe), { fixed, random: seeded(4) }));
    for (const d of days) expect(d.itemIds).not.toContain('ghost');
  });

  it('plans a week from a 300-item wardrobe quickly', () => {
    const categories: Category[] = ['tops', 'tops', 'bottoms', 'shoes', 'outerwear', 'accessories', 'belts', 'hats'];
    const colors = ['black', 'white', 'navy', 'grey', 'blue', 'red', 'green', 'cream'];
    const big = Array.from({ length: 300 }, (_, i) =>
      makeItem({
        name: `Piece ${i}`,
        category: categories[i % categories.length] ?? 'tops',
        colors: [colors[i % colors.length] ?? 'black'],
        styles: [i % 3 === 0 ? 'smart' : 'casual'],
      }),
    );
    const start = performance.now();
    const { days } = okDays(planWeek(rules, week(), makeContext(big), { random: seeded(11) }));
    const elapsed = performance.now() - start;
    expect(days).toHaveLength(7);
    expect(elapsed).toBeLessThan(2000);
  });
});

describe('restyleDay', () => {
  const wardrobe = mediumWardrobe();

  it('returns a look different from the excluded sets and varied vs the rest of the week', () => {
    const { days } = okDays(planWeek(rules, week(), makeContext(wardrobe), { random: seeded(6) }));
    const target = days[3];
    if (!target) throw new Error('missing day');
    const others = days.filter((d) => d.date !== target.date);
    const exclude = [target.itemIds];
    for (const seed of [1, 2, 3]) {
      const next = restyleDay(rules, { date: target.date, prompt: '' }, others, makeContext(wardrobe), {
        exclude,
        random: seeded(seed),
      });
      if (!next) throw new Error('expected a restyled day');
      expect(next.date).toBe(target.date);
      expect(setKey(next.itemIds)).not.toBe(setKey(target.itemIds));
      expect(others.map((o) => setKey(o.itemIds))).not.toContain(setKey(next.itemIds));
      exclude.push(next.itemIds);
    }
  });

  it('returns null when no different look exists', () => {
    const tee = makeItem({ name: 'Tee', category: 'tops' });
    const jeans = makeItem({ name: 'Jeans', category: 'bottoms' });
    const context = makeContext([tee, jeans]);
    const day = { date: START, prompt: '' };
    const all = [[tee.id, jeans.id], [tee.id], [jeans.id]];
    expect(restyleDay(rules, day, [], context, { exclude: all, random: seeded(1) })).toBeNull();
    expect(restyleDay(rules, day, [], makeContext([]))).toBeNull();
  });
});
