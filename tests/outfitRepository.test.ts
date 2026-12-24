import { Dexie } from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import type { ClothingItemDraft } from '../src/core/models/clothing';
import { WardrobeDatabase } from '../src/core/storage/database';
import {
  DexieOutfitRepository,
  OutfitNotFoundError,
  UnknownItemsError,
} from '../src/core/storage/outfitRepository';
import { DexieWardrobeRepository, type ProcessedImage } from '../src/core/storage/wardrobeRepository';

const openDatabases: Dexie[] = [];
let counter = 0;
const freshName = () => `outfit-test-${(counter += 1)}`;

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((db) => db.delete()));
});

function setup(name = freshName()) {
  let t = Date.parse('2026-01-01T00:00:00Z');
  const now = () => new Date((t += 1000));
  const db = new WardrobeDatabase(name);
  openDatabases.push(db);
  return { db, wardrobe: new DexieWardrobeRepository(db, now), outfits: new DexieOutfitRepository(db, now) };
}

const image = (): ProcessedImage => ({
  original: new Blob([new Uint8Array([1])], { type: 'image/jpeg' }),
  cutout: null,
  crop: null,
  outline: null,
  cropped: null,
  thumbnail: new Blob([new Uint8Array([2])], { type: 'image/jpeg' }),
  width: 10,
  height: 10,
});

const itemDraft = (name: string): ClothingItemDraft => ({
  name,
  category: 'tops',
  layer: null,
  colors: [],
  seasons: [],
  styles: [],
  tags: [],
  notes: '',
});

/** Adds items and returns their ids as a tuple matching the given names. */
async function addItems<const N extends readonly string[]>(
  wardrobe: DexieWardrobeRepository,
  ...names: N
): Promise<{ [K in keyof N]: string }> {
  const ids: string[] = [];
  for (const name of names) ids.push((await wardrobe.addItem(itemDraft(name), image())).id);
  return ids as { [K in keyof N]: string };
}

describe('DexieOutfitRepository', () => {
  it('creates and reads back an outfit with ordered item references', async () => {
    const { wardrobe, outfits } = setup();
    const [tee, jeans] = await addItems(wardrobe, 'Tee', 'Jeans');

    const created = await outfits.createOutfit({ name: ' Weekend ', itemIds: [jeans, tee], tags: ['Casual'], notes: '' });

    expect(await outfits.getOutfit(created.id)).toMatchObject({ name: 'Weekend', itemIds: [jeans, tee], tags: ['casual'] });
  });

  it('refuses to reference items that do not exist', async () => {
    const { db, wardrobe, outfits } = setup();
    const [tee] = await addItems(wardrobe, 'Tee');

    await expect(outfits.createOutfit({ name: 'X', itemIds: [tee, 'ghost'], tags: [], notes: '' })).rejects.toBeInstanceOf(
      UnknownItemsError,
    );
    expect(await db.outfits.count()).toBe(0);
  });

  it('updates pieces and metadata, keeping createdAt', async () => {
    const { wardrobe, outfits } = setup();
    const [tee, jeans, coat] = await addItems(wardrobe, 'Tee', 'Jeans', 'Coat');
    const created = await outfits.createOutfit({ name: 'Look', itemIds: [tee, jeans], tags: [], notes: '' });

    const updated = await outfits.updateOutfit(created.id, { name: 'Look', itemIds: [coat, jeans], tags: [], notes: 'cold' });

    expect(updated.itemIds).toEqual([coat, jeans]);
    expect(updated.createdAt).toBe(created.createdAt);
    expect(updated.updatedAt > created.updatedAt).toBe(true);
    await expect(outfits.updateOutfit('missing', { name: '', itemIds: [], tags: [], notes: '' })).rejects.toBeInstanceOf(
      OutfitNotFoundError,
    );
  });

  it('duplicates with a unique name and independent arrays', async () => {
    const { wardrobe, outfits } = setup();
    const [tee] = await addItems(wardrobe, 'Tee');
    const original = await outfits.createOutfit({ name: 'Look', itemIds: [tee], tags: ['a'], notes: '' });

    const first = await outfits.duplicateOutfit(original.id);
    const second = await outfits.duplicateOutfit(original.id);

    expect(first.name).toBe('Look (copy)');
    expect(second.name).toBe('Look (copy 2)');
    expect(first.id).not.toBe(original.id);
    expect(first.itemIds).toEqual([tee]);
  });

  it('lists most recently updated first and deletes', async () => {
    const { wardrobe, outfits } = setup();
    const [tee] = await addItems(wardrobe, 'Tee');
    const a = await outfits.createOutfit({ name: 'A', itemIds: [tee], tags: [], notes: '' });
    await outfits.createOutfit({ name: 'B', itemIds: [tee], tags: [], notes: '' });
    await outfits.updateOutfit(a.id, { name: 'A2', itemIds: [tee], tags: [], notes: '' });

    expect((await outfits.listOutfits()).map((o) => o.name)).toEqual(['A2', 'B']);
    await outfits.deleteOutfit(a.id);
    expect((await outfits.listOutfits()).map((o) => o.name)).toEqual(['B']);
  });

  it('removes a deleted item from outfits but keeps the outfits', async () => {
    const { wardrobe, outfits } = setup();
    const [tee, jeans] = await addItems(wardrobe, 'Tee', 'Jeans');
    const both = await outfits.createOutfit({ name: 'Both', itemIds: [tee, jeans], tags: [], notes: '' });
    const teeOnly = await outfits.createOutfit({ name: 'Tee only', itemIds: [tee], tags: [], notes: '' });

    await wardrobe.deleteItem(tee);

    expect((await outfits.getOutfit(both.id))?.itemIds).toEqual([jeans]);
    expect((await outfits.getOutfit(teeOnly.id))?.itemIds).toEqual([]);
  });
});

describe('collage layout persistence', () => {
  const piece = (itemId: string, x = 0.5) => ({ itemId, x, y: 0.5, w: 0.4, z: 0 });

  it('creates, updates and duplicates with the layout', async () => {
    const { wardrobe, outfits } = setup();
    const [tee, jeans] = await addItems(wardrobe, 'Tee', 'Jeans');
    const layout = { pieces: [piece(tee, 0.3), piece(jeans, 0.7)] };
    const created = await outfits.createOutfit({ name: 'Look', itemIds: [tee, jeans], tags: [], notes: '', layout });
    expect((await outfits.getOutfit(created.id))?.layout).toEqual(layout);

    const moved = { pieces: [piece(tee, 0.2), { ...piece(jeans, 0.8), z: 3 }] };
    await outfits.updateOutfit(created.id, { name: 'Look', itemIds: [tee, jeans], tags: [], notes: '', layout: moved });
    expect((await outfits.getOutfit(created.id))?.layout).toEqual(moved);

    const copy = await outfits.duplicateOutfit(created.id);
    expect(copy.layout).toEqual(moved);
    expect(copy.layout).not.toBe(moved);

    await outfits.updateOutfit(created.id, { name: 'Look', itemIds: [tee, jeans], tags: [], notes: '', layout: null });
    expect((await outfits.getOutfit(created.id))?.layout).toBeNull();
  });

  it('keeps the stored layout for remaining pieces when a draft has no layout', async () => {
    const { wardrobe, outfits } = setup();
    const [tee, jeans, coat] = await addItems(wardrobe, 'Tee', 'Jeans', 'Coat');
    const created = await outfits.createOutfit({
      name: 'Look',
      itemIds: [tee, jeans],
      tags: [],
      notes: '',
      layout: { pieces: [piece(tee), piece(jeans)] },
    });

    const updated = await outfits.updateOutfit(created.id, { name: 'Look', itemIds: [tee, coat], tags: [], notes: '' });

    expect(updated.layout).toEqual({ pieces: [piece(tee)] });
  });

  it('drops layout pieces that are not in the outfit when saving', async () => {
    const { wardrobe, outfits } = setup();
    const [tee, jeans] = await addItems(wardrobe, 'Tee', 'Jeans');
    const created = await outfits.createOutfit({
      name: 'Look',
      itemIds: [tee],
      tags: [],
      notes: '',
      layout: { pieces: [piece(tee), piece(jeans)] },
    });
    expect(created.layout).toEqual({ pieces: [piece(tee)] });
  });

  it('removes a deleted item from outfit layouts too', async () => {
    const { wardrobe, outfits } = setup();
    const [tee, jeans] = await addItems(wardrobe, 'Tee', 'Jeans');
    const both = await outfits.createOutfit({
      name: 'Both',
      itemIds: [tee, jeans],
      tags: [],
      notes: '',
      layout: { pieces: [piece(tee), piece(jeans)] },
    });
    const teeOnly = await outfits.createOutfit({
      name: 'Tee only',
      itemIds: [tee],
      tags: [],
      notes: '',
      layout: { pieces: [piece(tee)] },
    });

    await wardrobe.deleteItem(tee);

    expect((await outfits.getOutfit(both.id))?.layout).toEqual({ pieces: [piece(jeans)] });
    expect((await outfits.getOutfit(teeOnly.id))?.layout).toBeNull();
  });
});

describe('schema migration v1 → v2', () => {
  it('keeps existing v1 items and adds an empty outfits table', async () => {
    const name = freshName();
    const v1 = new Dexie(name);
    v1.version(1).stores({ items: 'id, category, createdAt, updatedAt, *tags', images: 'id' });
    await v1.table('items').add({ id: 'legacy', name: 'Legacy tee', category: 'tops', tags: [], createdAt: 'x', updatedAt: 'x' });
    v1.close();

    const db = new WardrobeDatabase(name);
    openDatabases.push(db);
    expect(await db.items.get('legacy')).toMatchObject({ name: 'Legacy tee' });
    expect(await db.outfits.count()).toBe(0);
    expect(db.verno).toBeGreaterThanOrEqual(2); // opens at the latest schema version
  });
});
