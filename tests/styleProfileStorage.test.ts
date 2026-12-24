import { Dexie } from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_INSPIRATION_PHOTOS, STYLE_PROFILE_KEY } from '../src/core/models/styleProfile';
import { BackupValidationError, createBackup, parseBackup, restoreBackup } from '../src/core/storage/backup';
import { WardrobeDatabase } from '../src/core/storage/database';
import {
  DexieStyleProfileRepository,
  InspirationLimitError,
  type InspirationInput,
} from '../src/core/storage/styleProfileRepository';
import { first } from './fixtures';

const openDatabases: Dexie[] = [];
let counter = 0;
let tick = 0;
const clock = () => new Date(Date.UTC(2026, 11, 24, 0, 0, (tick += 1)));

function setup() {
  counter += 1;
  const db = new WardrobeDatabase(`style-profile-test-${counter}`);
  openDatabases.push(db);
  return {
    db,
    repo: new DexieStyleProfileRepository(
      db,
      { knownColors: new Set(['navy', 'white', 'red', 'beige']), knownStyleWords: new Set(['minimalist', 'classic']) },
      clock,
    ),
  };
}

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((db) => db.delete()));
});

// Synthetic bytes only (never real photos).
const photo = (seed: number): InspirationInput => ({
  blob: new Blob([new Uint8Array([255, 216, seed, 200])], { type: 'image/jpeg' }),
  thumbnail: new Blob([new Uint8Array([255, 216, seed])], { type: 'image/jpeg' }),
  width: 800,
  height: 1200,
  colors: [
    { name: 'navy', share: 0.7 },
    { name: 'white', share: 0.3 },
  ],
});

describe('StyleProfileRepository', () => {
  it('saves a normalised profile and reads it back', async () => {
    const { repo } = setup();
    expect(await repo.getProfile()).toBeNull();
    const saved = await repo.saveProfile({
      favoriteColors: ['Navy', 'red', 'mauve'],
      avoidColors: ['red'],
      styleWords: ['minimalist', 'goth'],
      formalityLean: 1,
    });
    expect(saved).toMatchObject({ favoriteColors: ['navy'], avoidColors: ['red'], styleWords: ['minimalist'], formalityLean: 1 });
    expect(await repo.getProfile()).toEqual(saved);
  });

  it('adds, lists (newest first) and deletes inspiration photos', async () => {
    const { repo } = setup();
    const a = await repo.addInspiration(photo(1));
    const b = await repo.addInspiration(photo(2));
    expect((await repo.listInspiration()).map((p) => p.id)).toEqual([b.id, a.id]);
    await repo.deleteInspiration(a.id);
    expect((await repo.listInspiration()).map((p) => p.id)).toEqual([b.id]);
  });

  it('caps the number of inspiration photos', async () => {
    const { repo, db } = setup();
    await db.inspiration.bulkAdd(
      Array.from({ length: MAX_INSPIRATION_PHOTOS }, (_, i) => ({
        id: `p${i}`,
        blob: new Blob([]),
        thumbnail: new Blob([]),
        width: 1,
        height: 1,
        colors: [],
        createdAt: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}.000Z`,
      })),
    );
    await expect(repo.addInspiration(photo(1))).rejects.toBeInstanceOf(InspirationLimitError);
  });

  it('resets the profile and every photo', async () => {
    const { repo } = setup();
    await repo.saveProfile({ favoriteColors: ['navy'], avoidColors: [], styleWords: [], formalityLean: null });
    await repo.addInspiration(photo(1));
    await repo.resetStyle();
    expect(await repo.getProfile()).toBeNull();
    expect(await repo.listInspiration()).toEqual([]);
  });

  it('notifies observers of changes', async () => {
    const { repo } = setup();
    const seen: (string[] | null)[] = [];
    const sub = repo.observeProfile(
      (p) => seen.push(p ? p.favoriteColors : null),
      (error) => {
        throw error;
      },
    );
    await new Promise((r) => setTimeout(r, 20));
    await repo.saveProfile({ favoriteColors: ['white'], avoidColors: [], styleWords: [], formalityLean: null });
    await new Promise((r) => setTimeout(r, 20));
    sub.unsubscribe();
    expect(seen).toEqual([null, ['white']]);
  });
});

describe('schema migration v4 → v5', () => {
  it('keeps existing data and adds empty style profile and inspiration tables', async () => {
    counter += 1;
    const name = `style-profile-migration-${counter}`;
    const v4 = new Dexie(name);
    v4.version(1).stores({ items: 'id, category, createdAt, updatedAt, *tags', images: 'id' });
    v4.version(2).stores({ outfits: 'id, createdAt, updatedAt, *itemIds' });
    v4.version(3).stores({ stylistFeedback: 'id, createdAt, *itemIds' });
    v4.version(4).stores({ plans: 'date, outfitId, updatedAt' });
    await v4.table('items').add({ id: 'tee', name: 'Legacy tee', category: 'tops', tags: [], createdAt: 'x', updatedAt: 'x' });
    await v4.table('stylistFeedback').add({ id: 'fb', itemIds: ['tee'], rating: 'up', prompt: '', createdAt: 'x' });
    await v4.table('plans').add({ date: '2026-12-24', outfitId: null, itemIds: ['tee'], note: '', updatedAt: 'x' });
    v4.close();

    const db = new WardrobeDatabase(name);
    openDatabases.push(db);
    expect(await db.items.get('tee')).toMatchObject({ name: 'Legacy tee' });
    expect(await db.stylistFeedback.get('fb')).toMatchObject({ rating: 'up' });
    expect(await db.plans.get('2026-12-24')).toMatchObject({ itemIds: ['tee'] });
    expect(await db.styleProfile.count()).toBe(0);
    expect(await db.inspiration.count()).toBe(0);
    expect(db.verno).toBe(6);
  });
});

describe('style profile in backups', () => {
  async function withStyle() {
    const ctx = setup();
    await ctx.repo.saveProfile({ favoriteColors: ['navy'], avoidColors: ['red'], styleWords: ['classic'], formalityLean: 2 });
    await ctx.repo.addInspiration(photo(7));
    return ctx;
  }

  it('round-trips the profile and inspiration photos byte-exact, replacing existing ones', async () => {
    const source = await withStyle();
    const text = JSON.stringify(await createBackup(source.db));
    const target = setup();
    await target.repo.saveProfile({ favoriteColors: ['white'], avoidColors: [], styleWords: [], formalityLean: 0 });
    await target.repo.addInspiration(photo(9));

    await restoreBackup(target.db, parseBackup(text));

    expect(await target.repo.getProfile()).toEqual(await source.repo.getProfile());
    const [restored] = await target.repo.listInspiration();
    const [original] = await source.repo.listInspiration();
    if (!restored || !original) throw new Error('inspiration photo not restored');
    expect(restored.id).toBe(original.id);
    expect(restored.colors).toEqual(original.colors);
    expect(new Uint8Array(await restored.blob.arrayBuffer())).toEqual(new Uint8Array([255, 216, 7, 200]));
    expect(new Uint8Array(await restored.thumbnail.arrayBuffer())).toEqual(new Uint8Array([255, 216, 7]));
    expect(restored.blob.type).toBe('image/jpeg');
    expect(await target.db.inspiration.count()).toBe(1);
  });

  it('accepts older backups without style fields and restores them as empty', async () => {
    const source = setup();
    const json = JSON.parse(JSON.stringify(await createBackup(source.db))) as Record<string, unknown>;
    delete json.styleProfile;
    delete json.inspiration;
    const parsed = parseBackup(JSON.stringify(json));
    expect(parsed.styleProfile).toBeNull();
    expect(parsed.inspiration).toEqual([]);

    const target = await withStyle();
    await restoreBackup(target.db, parsed);
    expect(await target.db.styleProfile.get(STYLE_PROFILE_KEY)).toBeUndefined();
    expect(await target.db.inspiration.count()).toBe(0);
  });

  it('rejects damaged style data', async () => {
    const source = await withStyle();
    const valid = JSON.stringify(await createBackup(source.db));
    type Json = Record<string, unknown> & { styleProfile: Record<string, unknown>; inspiration: Record<string, unknown>[] };
    const mutate = (change: (json: Json) => void) => {
      const json = JSON.parse(valid) as Json;
      change(json);
      return () => parseBackup(JSON.stringify(json));
    };

    expect(mutate((j) => (j.styleProfile.formalityLean = 9))).toThrow(/style profile is not valid/);
    expect(mutate((j) => (j.styleProfile.favoriteColors = 'navy'))).toThrow(/style profile is not valid/);
    expect(mutate((j) => delete j.styleProfile.updatedAt)).toThrow(/style profile is not valid/);
    expect(mutate((j) => (j.styleProfile = [] as unknown as Record<string, unknown>))).toThrow(/style profile is not valid/);
    expect(mutate((j) => (first(j.inspiration).width = 0))).toThrow(/inspiration photo 1 is not valid/);
    expect(mutate((j) => (first(j.inspiration).colors = [{ name: 'navy', share: 2 }]))).toThrow(/inspiration photo 1/);
    expect(mutate((j) => delete first(j.inspiration).photo)).toThrow(/inspiration photo 1 is not valid/);
    expect(mutate((j) => (j.inspiration = [first(j.inspiration), first(j.inspiration)]))).toThrow(
      /duplicate inspiration photo ids/,
    );
    expect(mutate((j) => (j.inspiration = 'nope' as unknown as Record<string, unknown>[]))).toThrow(/incomplete/);
  });

  it('leaves the device untouched when an inspiration photo cannot be decoded', async () => {
    const source = await withStyle();
    const backup = parseBackup(JSON.stringify(await createBackup(source.db)));
    const damaged = first(backup.inspiration ?? []);
    damaged.photo.base64 = '###not-base64###';
    const target = setup();
    await target.repo.saveProfile({ favoriteColors: ['white'], avoidColors: [], styleWords: [], formalityLean: null });

    await expect(restoreBackup(target.db, backup)).rejects.toBeInstanceOf(BackupValidationError);
    expect((await target.repo.getProfile())?.favoriteColors).toEqual(['white']);
  });
});
