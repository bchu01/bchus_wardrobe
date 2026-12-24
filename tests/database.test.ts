import { Dexie } from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { WardrobeDatabase } from '../src/core/storage/database';

const openDatabases: Dexie[] = [];
let counter = 0;
const freshName = () => `database-test-${(counter += 1)}`;

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((db) => db.delete()));
});

describe('schema migration v2 → v3', () => {
  it('keeps existing items, photos and outfits and adds an empty stylistFeedback table', async () => {
    const name = freshName();
    const v2 = new Dexie(name);
    v2.version(1).stores({ items: 'id, category, createdAt, updatedAt, *tags', images: 'id' });
    v2.version(2).stores({ outfits: 'id, createdAt, updatedAt, *itemIds' });
    await v2.table('items').add({ id: 'tee', name: 'Legacy tee', category: 'tops', tags: [], createdAt: 'x', updatedAt: 'x' });
    await v2.table('images').add({ id: 'img', width: 1, height: 1 });
    await v2.table('outfits').add({ id: 'look', name: 'Legacy look', itemIds: ['tee'], createdAt: 'x', updatedAt: 'x' });
    v2.close();

    const db = new WardrobeDatabase(name);
    openDatabases.push(db);
    expect(await db.items.get('tee')).toMatchObject({ name: 'Legacy tee' });
    expect(await db.images.get('img')).toMatchObject({ width: 1 });
    expect(await db.outfits.get('look')).toMatchObject({ name: 'Legacy look', itemIds: ['tee'] });
    expect(await db.stylistFeedback.count()).toBe(0);
    expect(await db.plans.count()).toBe(0);
    expect(db.verno).toBe(6);
  });
});

describe('schema migration v3 → v4', () => {
  it('keeps existing data including stylist feedback and adds an empty plans table', async () => {
    const name = freshName();
    const v3 = new Dexie(name);
    v3.version(1).stores({ items: 'id, category, createdAt, updatedAt, *tags', images: 'id' });
    v3.version(2).stores({ outfits: 'id, createdAt, updatedAt, *itemIds' });
    v3.version(3).stores({ stylistFeedback: 'id, createdAt, *itemIds' });
    await v3.table('items').add({ id: 'tee', name: 'Legacy tee', category: 'tops', tags: [], createdAt: 'x', updatedAt: 'x' });
    await v3.table('outfits').add({ id: 'look', name: 'Legacy look', itemIds: ['tee'], createdAt: 'x', updatedAt: 'x' });
    await v3.table('stylistFeedback').add({ id: 'fb', itemIds: ['tee'], rating: 'up', prompt: '', createdAt: 'x' });
    v3.close();

    const db = new WardrobeDatabase(name);
    openDatabases.push(db);
    expect(await db.items.get('tee')).toMatchObject({ name: 'Legacy tee' });
    expect(await db.outfits.get('look')).toMatchObject({ name: 'Legacy look' });
    expect(await db.stylistFeedback.get('fb')).toMatchObject({ rating: 'up' });
    expect(await db.plans.count()).toBe(0);
    expect(db.verno).toBe(6);

    await db.plans.put({ date: '2026-12-24', outfitId: 'look', itemIds: null, note: '', updatedAt: 'x' });
    expect(await db.plans.where('outfitId').equals('look').count()).toBe(1);
  });
});
