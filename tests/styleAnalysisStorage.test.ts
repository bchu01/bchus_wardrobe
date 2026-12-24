import { Dexie } from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import type { ClothingItemDraft } from '../src/core/models/clothing';
import type { AiStyleAnalysis } from '../src/core/models/styleProfile';
import { createBackup, parseBackup, restoreBackup } from '../src/core/storage/backup';
import { WardrobeDatabase } from '../src/core/storage/database';
import { ANTHROPIC_API_KEY_SETTING, apiKeyHint, DexieSettingsRepository, InvalidApiKeyError } from '../src/core/storage/settingsRepository';
import { DexieStyleProfileRepository, InvalidStyleProfileError } from '../src/core/storage/styleProfileRepository';
import { DexieWardrobeRepository, type ProcessedImage } from '../src/core/storage/wardrobeRepository';
import { first } from './fixtures';

const openDatabases: Dexie[] = [];
let counter = 0;

function setup() {
  counter += 1;
  const db = new WardrobeDatabase(`style-analysis-test-${counter}`);
  openDatabases.push(db);
  return {
    db,
    settings: new DexieSettingsRepository(db),
    wardrobe: new DexieWardrobeRepository(db),
    profile: new DexieStyleProfileRepository(db, {
      knownColors: new Set(['navy', 'white', 'red', 'brown', 'black']),
      knownStyleWords: new Set(['minimalist', 'classic']),
    }),
  };
}

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((db) => db.delete()));
});

// A fake key shaped like a real one; never a real credential.
const FAKE_KEY = 'sk-ant-test-0000000000000000000000000000-WXYZ';

const draft: ClothingItemDraft = {
  name: 'Tee',
  category: 'tops',
  layer: 'base',
  colors: ['white'],
  seasons: [],
  styles: [],
  tags: [],
  notes: '',
};
// Synthetic bytes only (never real photos).
const image: ProcessedImage = {
  original: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
  cutout: null,
  crop: null,
  outline: null,
  cropped: null,
  thumbnail: new Blob([new Uint8Array([1])], { type: 'image/jpeg' }),
  width: 10,
  height: 10,
};

const analysis = (itemIds: string[]): AiStyleAnalysis => ({
  analyzedAt: '2026-12-24T10:00:00.000Z',
  model: 'claude-opus-5-6',
  photoCount: 12,
  summary: 'Relaxed tailoring in neutrals.',
  styleWords: ['minimalist'],
  colors: ['navy', 'white'],
  keywords: ['wide-leg', 'loafers'],
  formalityLean: 2,
  formulas: [{ name: 'Relaxed tailoring', description: 'Knit and trousers', pieceKeywords: ['knit'], ownedItemIds: itemIds }],
  shoppingList: [{ name: 'Brown loafers', category: 'shoes', color: 'brown', reason: 'Finishes it.', pairsWithItemIds: itemIds }],
});

describe('settings (API key)', () => {
  it('saves a trimmed key, reads it back and removes it', async () => {
    const { settings } = setup();
    expect(await settings.getAnthropicApiKey()).toBeNull();
    await settings.saveAnthropicApiKey(`  ${FAKE_KEY}\n`);
    expect(await settings.getAnthropicApiKey()).toBe(FAKE_KEY);
    expect(apiKeyHint(FAKE_KEY)).toBe('…WXYZ');
    await settings.removeAnthropicApiKey();
    expect(await settings.getAnthropicApiKey()).toBeNull();
  });

  it('rejects values that cannot be a key', async () => {
    const { settings } = setup();
    await expect(settings.saveAnthropicApiKey('')).rejects.toBeInstanceOf(InvalidApiKeyError);
    await expect(settings.saveAnthropicApiKey('short')).rejects.toBeInstanceOf(InvalidApiKeyError);
    await expect(settings.saveAnthropicApiKey('sk-ant has spaces in the middle of it')).rejects.toBeInstanceOf(InvalidApiKeyError);
  });

  it('is never written to a backup and survives a restore', async () => {
    const source = setup();
    await source.settings.saveAnthropicApiKey(FAKE_KEY);
    await source.wardrobe.addItem(draft, image);
    const text = JSON.stringify(await createBackup(source.db));
    expect(text).not.toContain(FAKE_KEY);
    expect(text).not.toContain(ANTHROPIC_API_KEY_SETTING);

    const target = setup();
    await target.settings.saveAnthropicApiKey(FAKE_KEY);
    await restoreBackup(target.db, parseBackup(text));
    expect(await target.settings.getAnthropicApiKey()).toBe(FAKE_KEY);
  });
});

describe('schema migration v5 → v6', () => {
  it('keeps v5 data (including the style profile) and adds an empty settings table', async () => {
    counter += 1;
    const name = `style-analysis-migration-${counter}`;
    const v5 = new Dexie(name);
    v5.version(1).stores({ items: 'id, category, createdAt, updatedAt, *tags', images: 'id' });
    v5.version(2).stores({ outfits: 'id, createdAt, updatedAt, *itemIds' });
    v5.version(3).stores({ stylistFeedback: 'id, createdAt, *itemIds' });
    v5.version(4).stores({ plans: 'date, outfitId, updatedAt' });
    v5.version(5).stores({ styleProfile: 'key', inspiration: 'id, createdAt' });
    await v5.table('items').add({ id: 'tee', name: 'Legacy tee', category: 'tops', tags: [], createdAt: 'x', updatedAt: 'x' });
    await v5.table('styleProfile').add({ key: 'me', favoriteColors: ['navy'], avoidColors: [], styleWords: [], formalityLean: 1, updatedAt: 'x' });
    await v5.table('inspiration').add({ id: 'pin', createdAt: 'x', width: 1, height: 1, colors: [] });
    v5.close();

    const db = new WardrobeDatabase(name);
    openDatabases.push(db);
    expect(db.verno).toBe(6);
    expect(await db.items.get('tee')).toMatchObject({ name: 'Legacy tee' });
    expect(await db.inspiration.get('pin')).toMatchObject({ width: 1 });
    expect(await db.settings.count()).toBe(0);
    const profile = await new DexieStyleProfileRepository(db).getProfile();
    expect(profile).toEqual({ favoriteColors: ['navy'], avoidColors: [], styleWords: [], formalityLean: 1, updatedAt: 'x' });
  });
});

describe('AI analysis on the style profile', () => {
  it('is saved, cleaned and kept when the survey is saved again without it', async () => {
    const { profile } = setup();
    const ai = { ...analysis(['tee']), colors: ['Navy', 'chartreuse'], styleWords: ['minimalist', 'goth'] };
    const saved = await profile.saveProfile({ favoriteColors: [], avoidColors: [], styleWords: [], formalityLean: null, ai });
    expect(saved.ai).toMatchObject({ colors: ['navy'], styleWords: ['minimalist'] });

    await profile.saveProfile({ favoriteColors: ['white'], avoidColors: [], styleWords: [], formalityLean: 1 });
    const reread = await profile.getProfile();
    expect(reread?.favoriteColors).toEqual(['white']);
    expect(reread?.ai).toEqual(saved.ai);

    await profile.saveProfile({ favoriteColors: ['white'], avoidColors: [], styleWords: [], formalityLean: 1, ai: null });
    expect((await profile.getProfile())?.ai).toBeNull();
  });

  it('rejects a malformed analysis', async () => {
    const { profile } = setup();
    const bad = { ...analysis([]), photoCount: -1 };
    await expect(
      profile.saveProfile({ favoriteColors: [], avoidColors: [], styleWords: [], formalityLean: null, ai: bad }),
    ).rejects.toBeInstanceOf(InvalidStyleProfileError);
  });

  it('round-trips through a backup, leaving out items deleted since the analysis', async () => {
    const source = setup();
    const tee = await source.wardrobe.addItem(draft, image);
    const gone = await source.wardrobe.addItem({ ...draft, name: 'Gone' }, image);
    await source.profile.saveProfile({ favoriteColors: ['navy'], avoidColors: [], styleWords: [], formalityLean: null, ai: analysis([tee.id, gone.id]) });
    await source.wardrobe.deleteItem(gone.id);

    const backup = await createBackup(source.db);
    expect(first(backup.styleProfile?.ai?.formulas ?? []).ownedItemIds).toEqual([tee.id]);
    const target = setup();
    await restoreBackup(target.db, parseBackup(JSON.stringify(backup)));
    const restored = await target.profile.getProfile();
    expect(restored?.ai).toEqual(analysis([tee.id]));
  });

  it('accepts backups without an ai field and rejects a damaged one', async () => {
    const source = setup();
    const tee = await source.wardrobe.addItem(draft, image);
    await source.profile.saveProfile({ favoriteColors: [], avoidColors: [], styleWords: [], formalityLean: null, ai: analysis([tee.id]) });
    const valid = JSON.stringify(await createBackup(source.db));
    type Json = { styleProfile: Record<string, unknown> & { ai: Record<string, unknown> } };
    const mutate = (change: (json: Json) => void) => {
      const json = JSON.parse(valid) as Json;
      change(json);
      return () => parseBackup(JSON.stringify(json));
    };

    expect(mutate((j) => delete (j.styleProfile as Record<string, unknown>).ai)().styleProfile?.ai).toBeUndefined();
    expect(mutate((j) => ((j.styleProfile as Record<string, unknown>).ai = null))().styleProfile?.ai).toBeNull();
    expect(mutate((j) => (j.styleProfile.ai.photoCount = 'many'))).toThrow(/style profile is not valid/);
    expect(mutate((j) => (j.styleProfile.ai.formulas = 'x'))).toThrow(/style profile is not valid/);
    expect(mutate((j) => (j.styleProfile.ai.summary = 's'.repeat(5000)))).toThrow(/style profile is not valid/);
    expect(mutate((j) => (j.styleProfile.ai.formalityLean = 4))).toThrow(/style profile is not valid/);
    expect(
      mutate((j) => (j.styleProfile.ai.shoppingList = [{ name: 'x', category: 'shoes', color: null, reason: '', pairsWithItemIds: ['ghost'] }])),
    ).toThrow(/style profile is not valid/);
  });
});
