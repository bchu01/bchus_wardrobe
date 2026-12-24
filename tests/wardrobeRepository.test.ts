import { afterEach, describe, expect, it } from 'vitest';
import type { ClothingItem, ClothingItemDraft } from '../src/core/models/clothing';
import { WardrobeDatabase } from '../src/core/storage/database';
import { DexieWardrobeRepository, ItemNotFoundError, type ProcessedImage } from '../src/core/storage/wardrobeRepository';

const openDatabases: WardrobeDatabase[] = [];
let dbCounter = 0;

function freshDatabaseName() {
  dbCounter += 1;
  return `wardrobe-test-${dbCounter}`;
}

function openRepository(name: string, now?: () => Date) {
  const db = new WardrobeDatabase(name);
  openDatabases.push(db);
  return { db, repository: new DexieWardrobeRepository(db, now) };
}

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((db) => db.delete()));
});

// Synthetic bytes only — never real wardrobe photos in fixtures.
const image = (): ProcessedImage => ({
  original: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' }),
  cutout: null,
  crop: null,
  outline: null,
  cropped: null,
  thumbnail: new Blob([new Uint8Array([5, 6])], { type: 'image/jpeg' }),
  width: 4032,
  height: 3024,
});

const draft = (overrides: Partial<ClothingItemDraft> = {}): ClothingItemDraft => ({
  name: 'White tee',
  category: 'tops',
  layer: 'base',
  colors: ['white'],
  seasons: ['summer'],
  styles: ['casual'],
  tags: ['cotton'],
  notes: '',
  ...overrides,
});

describe('DexieWardrobeRepository', () => {
  it('stores a traced outline with the photo', async () => {
    const { repository } = openRepository(freshDatabaseName());
    const outline = [
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.2 },
      { x: 0.5, y: 0.9 },
    ];
    const cropped = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const saved = await repository.addItem(draft(), { ...image(), outline, cropped });

    const stored = await repository.getImage(saved.imageId);
    expect(stored?.outline).toEqual(outline);
    expect(stored?.crop).toBeNull();
    expect(stored?.cropped?.type).toBe('image/png');

    const updated = await repository.updateItem(saved.id, draft(), image());
    expect((await repository.getImage(updated.imageId))?.outline).toBeNull();
  });

  it('saves an item with its image and reads both back', async () => {
    const { repository } = openRepository(freshDatabaseName());
    const saved = await repository.addItem(draft(), image());

    const loaded = await repository.getItem(saved.id);
    expect(loaded).toMatchObject({ name: 'White tee', category: 'tops', layer: 'base', tags: ['cotton'] });

    const storedImage = await repository.getImage(saved.imageId);
    expect(storedImage?.width).toBe(4032);
    expect(storedImage?.original.size).toBe(4);
    expect(storedImage?.thumbnail.size).toBe(2);
  });

  it('keeps data after the database is closed and reopened (app restart)', async () => {
    const name = freshDatabaseName();
    const first = openRepository(name);
    const saved = await first.repository.addItem(draft(), image());
    first.db.close();

    const second = openRepository(name);
    const items = await second.repository.listItems();
    expect(items.map((i) => i.id)).toEqual([saved.id]);
    expect(await second.repository.getImage(saved.imageId)).toBeDefined();
  });

  it('lists newest items first', async () => {
    let t = Date.parse('2026-01-01T00:00:00Z');
    const { repository } = openRepository(freshDatabaseName(), () => new Date((t += 1000)));
    await repository.addItem(draft({ name: 'First' }), image());
    await repository.addItem(draft({ name: 'Second' }), image());

    expect((await repository.listItems()).map((i) => i.name)).toEqual(['Second', 'First']);
  });

  it('deletes the item and its image together', async () => {
    const { repository } = openRepository(freshDatabaseName());
    const saved = await repository.addItem(draft(), image());

    await repository.deleteItem(saved.id);

    expect(await repository.getItem(saved.id)).toBeUndefined();
    expect(await repository.getImage(saved.imageId)).toBeUndefined();
  });

  it('updates metadata, keeps createdAt and bumps updatedAt', async () => {
    let t = Date.parse('2026-01-01T00:00:00Z');
    const { repository } = openRepository(freshDatabaseName(), () => new Date((t += 1000)));
    const saved = await repository.addItem(draft(), image());

    const updated = await repository.updateItem(saved.id, draft({ name: ' Grey tee ', colors: ['grey'] }));

    expect(updated).toMatchObject({ id: saved.id, name: 'Grey tee', colors: ['grey'], imageId: saved.imageId });
    expect(updated.createdAt).toBe(saved.createdAt);
    expect(updated.updatedAt > saved.updatedAt).toBe(true);
    expect(await repository.getItem(saved.id)).toEqual(updated);
  });

  it('replaces the photo and removes the old image', async () => {
    const { db, repository } = openRepository(freshDatabaseName());
    const saved = await repository.addItem(draft(), image());
    const replacement = { ...image(), width: 100, height: 200 };

    const updated = await repository.updateItem(saved.id, draft(), replacement);

    expect(updated.imageId).not.toBe(saved.imageId);
    expect(await repository.getImage(saved.imageId)).toBeUndefined();
    expect((await repository.getImage(updated.imageId))?.width).toBe(100);
    expect(await db.images.count()).toBe(1);
  });

  it('rejects updates to a missing item without writing anything', async () => {
    const { db, repository } = openRepository(freshDatabaseName());
    await expect(repository.updateItem('missing', draft(), image())).rejects.toBeInstanceOf(ItemNotFoundError);
    expect(await db.images.count()).toBe(0);
  });

  it('treats deleting a missing item as a no-op', async () => {
    const { repository } = openRepository(freshDatabaseName());
    await expect(repository.deleteItem('does-not-exist')).resolves.toBeUndefined();
  });

  it('does not leave an orphaned image when the item write fails', async () => {
    const { db, repository } = openRepository(freshDatabaseName());
    // Force the item insert to fail inside the transaction.
    db.items.hook('creating', () => {
      throw new Error('simulated failure');
    });

    await expect(repository.addItem(draft(), image())).rejects.toThrow('simulated failure');
    expect(await db.images.count()).toBe(0);
    expect(await db.items.count()).toBe(0);
  });

  it('notifies observers when items change', async () => {
    const { repository } = openRepository(freshDatabaseName());
    const snapshots: ClothingItem[][] = [];
    const sub = repository.observeItems(
      (items) => snapshots.push(items),
      (error) => {
        throw error;
      },
    );

    await waitFor(() => snapshots.length >= 1);
    await repository.addItem(draft(), image());
    await waitFor(() => snapshots.some((s) => s.length === 1));
    sub.unsubscribe();

    expect(snapshots[0]).toEqual([]);
    expect(snapshots.at(-1)?.length).toBe(1);
  });
});

async function waitFor(condition: () => boolean, timeoutMs = 2000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
