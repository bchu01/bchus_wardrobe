import { afterEach, describe, expect, it } from 'vitest';
import { WardrobeDatabase } from '../src/core/storage/database';
import { DexieOutfitRepository } from '../src/core/storage/outfitRepository';
import {
  DexiePlanRepository,
  InvalidPlanError,
  UnknownOutfitError,
  UnknownPlanItemsError,
} from '../src/core/storage/planRepository';
import type { DayPlan, StoredDayPlan } from '../src/core/models/plan';
import { makeItem } from './fixtures';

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
      itemIds: null,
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

describe('DexiePlanRepository styled looks', () => {
  async function withItems() {
    const ctx = await setup();
    await ctx.db.items.bulkPut([makeItem({ id: 'tee' }), makeItem({ id: 'jeans' }), makeItem({ id: 'boots' })]);
    return ctx;
  }

  it('sets a styled look (deduped) and replaces it with an outfit or another look', async () => {
    const { plans, look } = await withItems();
    const set = await plans.setPlan('2026-12-21', { outfitId: null, itemIds: ['tee', 'jeans', 'tee'], note: ' Work ' });
    expect(set).toEqual({
      date: '2026-12-21',
      outfitId: null,
      itemIds: ['tee', 'jeans'],
      note: 'Work',
      updatedAt: '2026-12-24T09:00:00.000Z',
    } satisfies DayPlan);

    await plans.setPlan('2026-12-21', { outfitId: null, itemIds: ['boots'], note: '' });
    expect(await plans.listPlans('2026-12-21', '2026-12-21')).toMatchObject([{ itemIds: ['boots'], outfitId: null }]);

    await plans.setPlan('2026-12-21', { outfitId: look.id, note: '' });
    expect(await plans.listPlans('2026-12-21', '2026-12-21')).toMatchObject([{ itemIds: null, outfitId: look.id }]);
  });

  it('rejects an outfit together with a styled look, empty looks and unknown items without writing', async () => {
    const { plans, db, look } = await withItems();
    await expect(plans.setPlan('2026-12-21', { outfitId: look.id, itemIds: ['tee'], note: '' })).rejects.toBeInstanceOf(
      InvalidPlanError,
    );
    await expect(plans.setPlan('2026-12-21', { outfitId: null, itemIds: [], note: 'x' })).rejects.toBeInstanceOf(
      InvalidPlanError,
    );
    const unknown = plans.setPlan('2026-12-21', { outfitId: null, itemIds: ['tee', 'ghost'], note: '' });
    await expect(unknown).rejects.toBeInstanceOf(UnknownPlanItemsError);
    await expect(unknown).rejects.toMatchObject({ missingIds: ['ghost'] });
    expect(await db.plans.count()).toBe(0);
  });

  it('keeps a styled look whose items were deleted, ids as stored', async () => {
    const { plans, db } = await withItems();
    await plans.setPlan('2026-12-22', { outfitId: null, itemIds: ['tee', 'jeans'], note: '' });
    await db.items.delete('tee');
    expect(await plans.listPlans('2026-12-22', '2026-12-22')).toMatchObject([{ itemIds: ['tee', 'jeans'] }]);
  });

  it('reads older records without itemIds as having no styled look', async () => {
    const { plans, db, look } = await withItems();
    const legacy: StoredDayPlan = { date: '2026-12-23', outfitId: look.id, note: 'old', updatedAt: '2026-01-01T00:00:00Z' };
    // Simulates a row written before styled looks existed.
    await db.plans.put(legacy as DayPlan);
    expect(await plans.listPlans('2026-12-23', '2026-12-23')).toEqual([{ ...legacy, itemIds: null }]);
  });

  it('setPlans writes several days at once, including clears', async () => {
    const { plans, look } = await withItems();
    await plans.setPlan('2026-12-23', { outfitId: null, note: 'to be cleared' });
    await plans.setPlans([
      { date: '2026-12-21', input: { outfitId: null, itemIds: ['tee', 'jeans'], note: '' } },
      { date: '2026-12-22', input: { outfitId: look.id, note: 'Office' } },
      { date: '2026-12-23', input: { outfitId: null, itemIds: null, note: '' } },
    ]);
    const week = await plans.listPlans('2026-12-21', '2026-12-27');
    expect(week.map((p) => [p.date, p.outfitId, p.itemIds, p.note])).toEqual([
      ['2026-12-21', null, ['tee', 'jeans'], ''],
      ['2026-12-22', look.id, null, 'Office'],
    ]);
  });

  it('setPlans is all-or-nothing when one entry is invalid', async () => {
    const { plans, db, look } = await withItems();
    await plans.setPlan('2026-12-25', { outfitId: null, note: 'keep me' });
    const before = await db.plans.toArray();

    await expect(
      plans.setPlans([
        { date: '2026-12-21', input: { outfitId: null, itemIds: ['tee'], note: '' } },
        { date: '2026-12-25', input: { outfitId: look.id, note: '' } },
        { date: '2026-12-22', input: { outfitId: null, itemIds: ['ghost'], note: '' } },
      ]),
    ).rejects.toBeInstanceOf(UnknownPlanItemsError);
    await expect(
      plans.setPlans([
        { date: '2026-12-21', input: { outfitId: null, itemIds: ['tee'], note: '' } },
        { date: '2026-12-21', input: { outfitId: null, itemIds: ['jeans'], note: '' } },
      ]),
    ).rejects.toBeInstanceOf(InvalidPlanError);
    await expect(
      plans.setPlans([
        { date: '2026-12-21', input: { outfitId: null, itemIds: ['tee'], note: '' } },
        { date: 'nope', input: { outfitId: null, note: 'x' } },
      ]),
    ).rejects.toBeInstanceOf(InvalidPlanError);

    expect(await db.plans.toArray()).toEqual(before);
  });
});

async function waitFor(condition: () => boolean, timeoutMs = 2000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
