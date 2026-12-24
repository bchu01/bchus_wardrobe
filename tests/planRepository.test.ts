import { afterEach, describe, expect, it } from 'vitest';
import { WardrobeDatabase } from '../src/core/storage/database';
import { DexieOutfitRepository } from '../src/core/storage/outfitRepository';
import { DexiePlanRepository, InvalidPlanError, UnknownOutfitError } from '../src/core/storage/planRepository';
import type { DayPlan } from '../src/core/models/plan';

const openDatabases: WardrobeDatabase[] = [];
let counter = 0;

async function setup() {
  counter += 1;
  const db = new WardrobeDatabase(`plan-test-${counter}`);
  openDatabases.push(db);
  const now = () => new Date('2026-12-24T09:00:00.000Z');
  const outfits = new DexieOutfitRepository(db);
  // Outfits can be empty of pieces, so no wardrobe items are needed here.
  const look = await outfits.createOutfit({ name: 'Look', itemIds: [], tags: [], notes: '' });
  return { db, plans: new DexiePlanRepository(db, now), outfits, look };
}

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((db) => db.delete()));
});

describe('DexiePlanRepository', () => {
  it('sets, replaces and lists plans in an inclusive date range', async () => {
    const { plans, look } = await setup();
    await plans.setPlan('2026-12-21', { outfitId: look.id, note: '  Work  ' });
    await plans.setPlan('2026-12-27', { outfitId: look.id, note: '' });
    await plans.setPlan('2026-12-28', { outfitId: look.id, note: 'next week' });
    const replaced = await plans.setPlan('2026-12-21', { outfitId: look.id, note: 'Dinner with Sam' });

    expect(replaced).toEqual({
      date: '2026-12-21',
      outfitId: look.id,
      note: 'Dinner with Sam',
      updatedAt: '2026-12-24T09:00:00.000Z',
    } satisfies DayPlan);
    const week = await plans.listPlans('2026-12-21', '2026-12-27');
    expect(week.map((p) => [p.date, p.note])).toEqual([
      ['2026-12-21', 'Dinner with Sam'],
      ['2026-12-27', ''],
    ]);
    expect(await plans.listPlans('2026-12-28', '2026-12-21')).toEqual([]);
  });

  it('rejects unknown outfits and invalid dates without writing', async () => {
    const { plans, db, look } = await setup();
    await expect(plans.setPlan('2026-12-21', { outfitId: 'ghost', note: '' })).rejects.toBeInstanceOf(UnknownOutfitError);
    await expect(plans.setPlan('2026-02-30', { outfitId: look.id, note: '' })).rejects.toBeInstanceOf(InvalidPlanError);
    await expect(plans.clearPlan('tomorrow')).rejects.toBeInstanceOf(InvalidPlanError);
    await expect(plans.listPlans('x', '2026-12-21')).rejects.toBeInstanceOf(InvalidPlanError);
    expect(await db.plans.count()).toBe(0);
  });

  it('deletes the row for an empty plan and on clear', async () => {
    const { plans, db, look } = await setup();
    await plans.setPlan('2026-12-22', { outfitId: look.id, note: '' });
    expect(await plans.setPlan('2026-12-22', { outfitId: null, note: '   ' })).toBeNull();
    expect(await db.plans.count()).toBe(0);

    await plans.setPlan('2026-12-23', { outfitId: null, note: 'Gym' });
    await plans.clearPlan('2026-12-23');
    await plans.clearPlan('2026-12-23'); // clearing an empty day is a no-op
    expect(await db.plans.count()).toBe(0);
  });

  it('keeps a plan whose outfit was deleted and returns its outfitId as stored', async () => {
    const { plans, outfits, look } = await setup();
    await plans.setPlan('2026-12-24', { outfitId: look.id, note: 'Party' });
    await outfits.deleteOutfit(look.id);
    expect(await plans.listPlans('2026-12-24', '2026-12-24')).toMatchObject([{ outfitId: look.id, note: 'Party' }]);
  });

  it('notifies observers of changes in range', async () => {
    const { plans, look } = await setup();
    const seen: DayPlan[][] = [];
    const subscription = plans.observePlans('2026-12-21', '2026-12-27', (p) => seen.push(p), (error) => {
      throw error;
    });
    await waitFor(() => seen.length >= 1);
    await plans.setPlan('2026-12-25', { outfitId: look.id, note: '' });
    await waitFor(() => seen.some((p) => p.length === 1));
    subscription.unsubscribe();
    expect(seen[0]).toEqual([]);
  });
});

async function waitFor(condition: () => boolean, timeoutMs = 2000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
