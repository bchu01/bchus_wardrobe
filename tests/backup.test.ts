import { afterEach, describe, expect, it } from 'vitest';
import type { ClothingItemDraft } from '../src/core/models/clothing';
import {
  BACKUP_FORMAT,
  BackupValidationError,
  backupFileName,
  createBackup,
  parseBackup,
  restoreBackup,
} from '../src/core/storage/backup';
import { WardrobeDatabase } from '../src/core/storage/database';
import { DexieOutfitRepository } from '../src/core/storage/outfitRepository';
import { DexiePlanRepository } from '../src/core/storage/planRepository';
import { DexieStylistFeedbackRepository } from '../src/core/storage/stylistFeedbackRepository';
import { DexieWardrobeRepository, type ProcessedImage } from '../src/core/storage/wardrobeRepository';
import { first } from './fixtures';

const openDatabases: WardrobeDatabase[] = [];
let counter = 0;

function setup() {
  counter += 1;
  const db = new WardrobeDatabase(`backup-test-${counter}`);
  openDatabases.push(db);
  return {
    db,
    wardrobe: new DexieWardrobeRepository(db),
    outfits: new DexieOutfitRepository(db),
    feedback: new DexieStylistFeedbackRepository(db),
    plans: new DexiePlanRepository(db),
  };
}

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((db) => db.delete()));
});

// Synthetic bytes, including values > 127 to exercise binary encoding.
const image = (seed: number): ProcessedImage => ({
  original: new Blob([new Uint8Array([seed, 200, 255, 0, 17])], { type: 'image/jpeg' }),
  // Odd seeds get a background-removed PNG cutout, even ones don't.
  cutout: seed % 2 === 1 ? new Blob([new Uint8Array([137, 80, 78, 71, seed])], { type: 'image/png' }) : null,
  // Even seeds get a manual crop (stored as a cropped JPEG) instead.
  crop: seed % 2 === 0 ? { x: 0.1, y: 0.2, width: 0.5, height: 0.6 } : null,
  outline: null,
  cropped: seed % 2 === 0 ? new Blob([new Uint8Array([255, 216, seed])], { type: 'image/jpeg' }) : null,
  thumbnail: new Blob([new Uint8Array([seed, 128])], { type: 'image/jpeg' }),
  width: 400,
  height: 300,
});

const triangle = [
  { x: 0.1, y: 0.1 },
  { x: 0.9, y: 0.2 },
  { x: 0.5, y: 0.95 },
];

// A traced outline: transparent PNG in `cropped`, no cutout or box crop.
const tracedImage = (): ProcessedImage => ({
  original: new Blob([new Uint8Array([3, 200, 255, 0, 17])], { type: 'image/jpeg' }),
  cutout: null,
  crop: null,
  outline: triangle,
  cropped: new Blob([new Uint8Array([137, 80, 78, 71, 3])], { type: 'image/png' }),
  thumbnail: new Blob([new Uint8Array([3, 128])], { type: 'image/png' }),
  width: 400,
  height: 300,
});

const draft = (name: string): ClothingItemDraft => ({
  name,
  category: 'tops',
  layer: 'base',
  colors: ['white'],
  seasons: ['summer'],
  styles: [],
  tags: ['x'],
  notes: '',
});

async function seeded() {
  const ctx = setup();
  const tee = await ctx.wardrobe.addItem(draft('Tee'), image(1));
  const shirt = await ctx.wardrobe.addItem(draft('Shirt'), image(2));
  await ctx.outfits.createOutfit({ name: 'Look', itemIds: [tee.id, shirt.id], tags: [], notes: '' });
  return { ...ctx, tee, shirt };
}

describe('backup round trip', () => {
  it('restores items, photos (byte-exact) and outfits into an empty device', async () => {
    const source = await seeded();
    const text = JSON.stringify(await createBackup(source.db));

    const target = setup();
    const summary = await restoreBackup(target.db, parseBackup(text));

    expect(summary).toMatchObject({ items: 2, outfits: 1 });
    expect(await target.wardrobe.listItems()).toEqual(await source.wardrobe.listItems());
    expect(await target.outfits.listOutfits()).toEqual(await source.outfits.listOutfits());
    const restored = await target.wardrobe.getImage(source.tee.imageId);
    if (!restored) throw new Error('image not restored');
    expect(new Uint8Array(await restored.original.arrayBuffer())).toEqual(new Uint8Array([1, 200, 255, 0, 17]));
    expect(restored.original.type).toBe('image/jpeg');
    expect(restored.cutout?.type).toBe('image/png');
    if (!restored.cutout) throw new Error('cutout not restored');
    expect(new Uint8Array(await restored.cutout.arrayBuffer())).toEqual(new Uint8Array([137, 80, 78, 71, 1]));
    const shirtImage = await target.wardrobe.getImage(source.shirt.imageId);
    expect(shirtImage?.cutout).toBeNull();
    expect(shirtImage?.crop).toEqual({ x: 0.1, y: 0.2, width: 0.5, height: 0.6 });
    if (!shirtImage?.cropped) throw new Error('cropped photo not restored');
    expect(new Uint8Array(await shirtImage.cropped.arrayBuffer())).toEqual(new Uint8Array([255, 216, 2]));
  });

  it('replaces existing data rather than merging', async () => {
    const source = await seeded();
    const text = JSON.stringify(await createBackup(source.db));
    const target = setup();
    await target.wardrobe.addItem(draft('Will be replaced'), image(9));

    await restoreBackup(target.db, parseBackup(text));

    expect((await target.wardrobe.listItems()).map((i) => i.name).sort()).toEqual(['Shirt', 'Tee']);
    expect(await target.db.images.count()).toBe(2);
  });

  it('leaves the device untouched when a photo cannot be decoded', async () => {
    const source = await seeded();
    const backup = parseBackup(JSON.stringify(await createBackup(source.db)));
    first(backup.images).original.base64 = '###not-base64###';
    const target = setup();
    await target.wardrobe.addItem(draft('Keep me'), image(9));

    await expect(restoreBackup(target.db, backup)).rejects.toBeInstanceOf(BackupValidationError);
    expect((await target.wardrobe.listItems()).map((i) => i.name)).toEqual(['Keep me']);
  });
});

const eraseStrokes = [
  {
    points: [
      { x: 0.2, y: 0.3 },
      { x: 0.4, y: 0.35 },
    ],
    size: 0.05,
  },
  { points: [{ x: 0.8, y: 0.1 }], size: 0.1 },
];

// An erased photo (no crop): transparent PNG in `cropped`.
const erasedImage = (): ProcessedImage => ({
  original: new Blob([new Uint8Array([4, 200, 255, 0, 17])], { type: 'image/jpeg' }),
  cutout: null,
  crop: null,
  outline: null,
  cropped: new Blob([new Uint8Array([137, 80, 78, 71, 4])], { type: 'image/png' }),
  erase: eraseStrokes,
  thumbnail: new Blob([new Uint8Array([4, 128])], { type: 'image/png' }),
  width: 400,
  height: 300,
});

describe('erasing in backups', () => {
  it('round-trips eraser strokes and the erased PNG', async () => {
    const source = setup();
    const tee = await source.wardrobe.addItem(draft('Tee'), erasedImage());
    const target = setup();
    await restoreBackup(target.db, parseBackup(JSON.stringify(await createBackup(source.db))));

    const restored = await target.wardrobe.getImage(tee.imageId);
    expect(restored?.erase).toEqual(eraseStrokes);
    if (!restored?.cropped) throw new Error('erased photo not restored');
    expect(restored.cropped.type).toBe('image/png');
  });

  it('accepts photos without an erase field and restores them as unerased', async () => {
    const source = await seeded();
    const json = JSON.parse(JSON.stringify(await createBackup(source.db))) as { images: Record<string, unknown>[] };
    for (const img of json.images) delete img.erase;
    const parsed = parseBackup(JSON.stringify(json));
    expect(parsed.images.every((i) => i.erase === null)).toBe(true);
    const target = setup();
    await restoreBackup(target.db, parsed);
    expect((await target.db.images.toArray()).every((i) => i.erase === null)).toBe(true);
  });

  it('rejects damaged eraser strokes', async () => {
    const source = setup();
    await source.wardrobe.addItem(draft('Tee'), erasedImage());
    const text = JSON.stringify(await createBackup(source.db));
    const withErase = (erase: unknown) => {
      const json = JSON.parse(text) as { images: Record<string, unknown>[] };
      first(json.images).erase = erase;
      return JSON.stringify(json);
    };

    expect(first(parseBackup(withErase(eraseStrokes)).images).erase).toEqual(eraseStrokes);
    expect(first(parseBackup(withErase(null)).images).erase).toBeNull();
    const dab = { points: [{ x: 0.5, y: 0.5 }], size: 0.05 };
    for (const bad of [
      'nope',
      [],
      [{ points: [], size: 0.05 }],
      [{ points: [{ x: 1.5, y: 0.5 }], size: 0.05 }],
      [{ points: [{ x: 0.5, y: 'low' }], size: 0.05 }],
      [{ points: [null], size: 0.05 }],
      [{ points: [{ x: 0.5, y: 0.5 }], size: 0 }],
      [{ points: [{ x: 0.5, y: 0.5 }], size: 0.9 }],
      [{ points: [{ x: 0.5, y: 0.5 }] }],
      [{ points: Array.from({ length: 501 }, () => ({ x: 0.5, y: 0.5 })), size: 0.05 }],
      Array.from({ length: 201 }, () => dab),
    ]) {
      expect(() => parseBackup(withErase(bad)), JSON.stringify(bad).slice(0, 80)).toThrow(/photo 1/);
    }
  });
});

describe('traced outlines in backups', () => {
  it('round-trips the outline and its transparent PNG', async () => {
    const source = setup();
    const scarf = await source.wardrobe.addItem(draft('Scarf'), tracedImage());
    const target = setup();
    await restoreBackup(target.db, parseBackup(JSON.stringify(await createBackup(source.db))));

    const restored = await target.wardrobe.getImage(scarf.imageId);
    expect(restored?.outline).toEqual(triangle);
    expect(restored?.crop).toBeNull();
    expect(restored?.cutout).toBeNull();
    if (!restored?.cropped) throw new Error('traced photo not restored');
    expect(restored.cropped.type).toBe('image/png');
    expect(new Uint8Array(await restored.cropped.arrayBuffer())).toEqual(new Uint8Array([137, 80, 78, 71, 3]));
  });

  it('rejects damaged outlines', async () => {
    const source = setup();
    await source.wardrobe.addItem(draft('Scarf'), tracedImage());
    const text = JSON.stringify(await createBackup(source.db));
    const withOutline = (outline: unknown) => {
      const json = JSON.parse(text) as { images: Record<string, unknown>[] };
      first(json.images).outline = outline;
      return JSON.stringify(json);
    };

    expect(first(parseBackup(withOutline(triangle)).images).outline).toEqual(triangle);
    expect(first(parseBackup(withOutline(null)).images).outline).toBeNull();
    const tooMany = Array.from({ length: 601 }, (_, i) => ({ x: (i % 10) / 10, y: 0.5 }));
    for (const bad of [
      'nope',
      [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }],
      [...triangle.slice(0, 2), { x: 1.5, y: 0.5 }],
      [...triangle.slice(0, 2), { x: 0.5, y: 'low' }],
      [...triangle.slice(0, 2), null],
      tooMany,
    ]) {
      expect(() => parseBackup(withOutline(bad)), JSON.stringify(bad).slice(0, 80)).toThrow(/photo 1/);
    }
  });
});

describe('collage layouts in backups', () => {
  it('round-trips an outfit layout', async () => {
    const source = await seeded();
    const look = first(await source.outfits.listOutfits());
    const layout = {
      pieces: [
        { itemId: source.tee.id, x: 0.3, y: 0.4, w: 0.5, z: 2 },
        { itemId: source.shirt.id, x: 0.7, y: 0.6, w: 0.45, z: 1 },
      ],
    };
    await source.outfits.updateOutfit(look.id, { ...look, layout });

    const target = setup();
    await restoreBackup(target.db, parseBackup(JSON.stringify(await createBackup(source.db))));

    expect((await target.outfits.getOutfit(look.id))?.layout).toEqual(layout);
  });

  it('rejects damaged layouts', async () => {
    const source = await seeded();
    const look = first(await source.outfits.listOutfits());
    const text = JSON.stringify(await createBackup(source.db));
    const withLayout = (layout: unknown) => {
      const json = JSON.parse(text) as { outfits: Record<string, unknown>[] };
      first(json.outfits).layout = layout;
      return JSON.stringify(json);
    };
    const good = { itemId: source.tee.id, x: 0.5, y: 0.5, w: 0.5, z: 0 };

    expect(() => parseBackup(withLayout({ pieces: [good] }))).not.toThrow();
    expect(parseBackup(withLayout(null)).outfits[0]?.layout).toBeNull();
    for (const bad of [
      'nope',
      { pieces: 'nope' },
      { pieces: [{ ...good, x: 2 }] },
      { pieces: [{ ...good, w: 'big' }] },
      { pieces: [{ ...good, z: 0.5 }] },
      { pieces: [{ ...good, itemId: 'ghost' }] },
      { pieces: [good, good] },
    ]) {
      expect(() => parseBackup(withLayout(bad)), JSON.stringify(bad)).toThrow(BackupValidationError);
    }
    expect(look.layout).toBeUndefined();
  });
});

describe('older backups', () => {
  it('accept outfits without a layout field', async () => {
    const source = await seeded();
    const json = JSON.parse(JSON.stringify(await createBackup(source.db))) as { outfits: Record<string, unknown>[] };
    expect(json.outfits.every((o) => !('layout' in o))).toBe(true);
    const parsed = parseBackup(JSON.stringify(json));
    expect(first(parsed.outfits).layout).toBeUndefined();
    const target = setup();
    await restoreBackup(target.db, parsed);
    expect(await target.outfits.listOutfits()).toEqual(await source.outfits.listOutfits());
  });

  it('accept photos without a cutout field', async () => {
    const source = await seeded();
    const json = JSON.parse(JSON.stringify(await createBackup(source.db))) as { images: Record<string, unknown>[] };
    for (const img of json.images) delete img.cutout;
    const parsed = parseBackup(JSON.stringify(json));
    expect(parsed.images.every((i) => i.cutout === null)).toBe(true);
  });

  it('accepts photos without crop fields (older backups)', async () => {
    const source = await seeded();
    const json = JSON.parse(JSON.stringify(await createBackup(source.db))) as { images: Record<string, unknown>[] };
    for (const img of json.images) {
      delete img.crop;
      delete img.cropped;
    }
    const parsed = parseBackup(JSON.stringify(json));
    expect(parsed.images.every((i) => i.crop === null && i.cropped === null)).toBe(true);
  });

  it('accepts photos without an outline field', async () => {
    const source = await seeded();
    const json = JSON.parse(JSON.stringify(await createBackup(source.db))) as { images: Record<string, unknown>[] };
    for (const img of json.images) delete img.outline;
    const parsed = parseBackup(JSON.stringify(json));
    expect(parsed.images.every((i) => i.outline === null)).toBe(true);
    const target = setup();
    await restoreBackup(target.db, parsed);
    expect((await target.db.images.toArray()).every((i) => i.outline === null)).toBe(true);
  });

  it('rejects a photo with an out-of-range crop', async () => {
    const source = await seeded();
    const json = JSON.parse(JSON.stringify(await createBackup(source.db))) as { images: Record<string, unknown>[] };
    const [img] = json.images;
    if (!img) throw new Error('no images');
    img.crop = { x: 0, y: 0, width: 2, height: 0.5 };
    expect(() => parseBackup(JSON.stringify(json))).toThrow(/photo 1/);
  });
});

describe('parseBackup validation', () => {
  async function validBackupObject() {
    const source = await seeded();
    return JSON.parse(JSON.stringify(await createBackup(source.db))) as Record<string, unknown> & {
      items: Record<string, unknown>[];
      outfits?: Record<string, unknown>[];
      images: unknown[];
    };
  }

  const rejects = (value: unknown, message: RegExp) =>
    expect(() => parseBackup(typeof value === 'string' ? value : JSON.stringify(value))).toThrow(message);

  it('rejects non-JSON and foreign JSON', () => {
    rejects('not json', /not valid JSON/);
    rejects({ hello: 'world' }, /not a wardrobe backup/);
  });

  it('rejects newer versions with a helpful message', () => {
    rejects({ format: BACKUP_FORMAT, version: 99 }, /newer version/);
  });

  it('rejects damaged records and broken references', async () => {
    const badCategory = await validBackupObject();
    first(badCategory.items).category = 'socks';
    rejects(badCategory, /item 1 is not valid/);

    const missingPhoto = await validBackupObject();
    missingPhoto.images = [];
    rejects(missingPhoto, /photo for .* is missing/);

    const danglingOutfit = await validBackupObject();
    first(danglingOutfit.outfits ?? []).itemIds = ['ghost'];
    rejects(danglingOutfit, /refers to clothing that is missing/);

    const truncated = await validBackupObject();
    delete truncated.outfits;
    rejects(truncated, /incomplete/);
  });
});

describe('stylist feedback in backups', () => {
  async function withFeedback() {
    const ctx = await seeded();
    await ctx.feedback.addFeedback({ itemIds: [ctx.tee.id, ctx.shirt.id], rating: 'up', prompt: 'dinner' });
    await ctx.feedback.addFeedback({ itemIds: [ctx.shirt.id], rating: 'down', prompt: '' });
    return ctx;
  }

  it('round-trips feedback and replaces existing feedback on restore', async () => {
    const source = await withFeedback();
    const text = JSON.stringify(await createBackup(source.db));
    const target = setup();
    const keep = await target.wardrobe.addItem(draft('Old'), image(9));
    await target.feedback.addFeedback({ itemIds: [keep.id], rating: 'up', prompt: 'old' });

    await restoreBackup(target.db, parseBackup(text));

    expect(await target.feedback.listFeedback()).toEqual(await source.feedback.listFeedback());
  });

  it('accepts older backups without a stylistFeedback field and restores it as empty', async () => {
    const source = await withFeedback();
    const json = JSON.parse(JSON.stringify(await createBackup(source.db))) as Record<string, unknown>;
    delete json.stylistFeedback;
    const parsed = parseBackup(JSON.stringify(json));
    expect(parsed.stylistFeedback).toEqual([]);
    const target = setup();
    const old = await target.wardrobe.addItem(draft('Old'), image(9));
    await target.feedback.addFeedback({ itemIds: [old.id], rating: 'up', prompt: '' });

    await restoreBackup(target.db, parsed);

    expect(await target.feedback.listFeedback()).toEqual([]);
  });

  it('rejects damaged feedback', async () => {
    const source = await withFeedback();
    const valid = JSON.stringify(await createBackup(source.db));
    type Json = Record<string, unknown> & { stylistFeedback: Record<string, unknown>[] };
    const mutate = (change: (json: Json) => void) => {
      const json = JSON.parse(valid) as Json;
      change(json);
      return () => parseBackup(JSON.stringify(json));
    };

    expect(mutate((j) => (first(j.stylistFeedback).rating = 'meh'))).toThrow(/stylist feedback 1 is not valid/);
    expect(mutate((j) => (first(j.stylistFeedback).itemIds = []))).toThrow(/stylist feedback 1 is not valid/);
    expect(mutate((j) => (first(j.stylistFeedback).itemIds = [source.tee.id, source.tee.id]))).toThrow(/stylist feedback 1/);
    expect(mutate((j) => (first(j.stylistFeedback).itemIds = ['ghost']))).toThrow(/stylist feedback 1 is not valid/);
    expect(mutate((j) => (first(j.stylistFeedback).prompt = 5))).toThrow(/stylist feedback 1 is not valid/);
    expect(mutate((j) => delete first(j.stylistFeedback).createdAt)).toThrow(/stylist feedback 1 is not valid/);
    expect(mutate((j) => (j.stylistFeedback = [first(j.stylistFeedback), first(j.stylistFeedback)]))).toThrow(
      /duplicate stylist feedback ids/,
    );
    expect(mutate((j) => (j.stylistFeedback = 'nope' as unknown as Record<string, unknown>[]))).toThrow(/incomplete/);
  });
});

describe('week plans in backups', () => {
  async function withPlans() {
    const ctx = await seeded();
    const [look] = await ctx.outfits.listOutfits();
    if (!look) throw new Error('Expected a seeded outfit');
    await ctx.plans.setPlan('2026-12-24', { outfitId: look.id, note: 'Dinner with Sam' });
    await ctx.plans.setPlan('2026-12-25', { outfitId: null, note: 'Gym' });
    return { ...ctx, look };
  }

  it('round-trips plans and replaces existing plans on restore', async () => {
    const source = await withPlans();
    const text = JSON.stringify(await createBackup(source.db));
    const target = setup();
    await target.plans.setPlan('2026-12-30', { outfitId: null, note: 'old' });

    await restoreBackup(target.db, parseBackup(text));

    expect(await target.plans.listPlans('2026-01-01', '2027-12-31')).toEqual(
      await source.plans.listPlans('2026-01-01', '2027-12-31'),
    );
  });

  it('exports plans whose outfit was deleted without the dangling reference', async () => {
    const source = await withPlans();
    await source.plans.setPlan('2026-12-26', { outfitId: source.look.id, note: '' });
    await source.outfits.deleteOutfit(source.look.id);

    const backup = await createBackup(source.db);

    expect(backup.plans?.map((p) => [p.date, p.outfitId, p.note])).toEqual([
      ['2026-12-24', null, 'Dinner with Sam'],
      ['2026-12-25', null, 'Gym'],
    ]);
    expect(() => parseBackup(JSON.stringify(backup))).not.toThrow();
  });

  it('accepts older backups without a plans field and restores them as empty', async () => {
    const source = await withPlans();
    const json = JSON.parse(JSON.stringify(await createBackup(source.db))) as Record<string, unknown>;
    delete json.plans;
    const parsed = parseBackup(JSON.stringify(json));
    expect(parsed.plans).toEqual([]);
    const target = setup();
    await target.plans.setPlan('2026-12-30', { outfitId: null, note: 'old' });

    await restoreBackup(target.db, parsed);

    expect(await target.db.plans.count()).toBe(0);
  });

  it('rejects damaged plans', async () => {
    const source = await withPlans();
    const valid = JSON.stringify(await createBackup(source.db));
    type Json = Record<string, unknown> & { plans: Record<string, unknown>[] };
    const mutate = (change: (json: Json) => void) => {
      const json = JSON.parse(valid) as Json;
      change(json);
      return () => parseBackup(JSON.stringify(json));
    };

    expect(mutate((j) => (first(j.plans).date = '2026-02-30'))).toThrow(/planned day 1 is not valid/);
    expect(mutate((j) => (first(j.plans).date = 'Dec 24'))).toThrow(/planned day 1 is not valid/);
    expect(mutate((j) => (first(j.plans).outfitId = 'ghost'))).toThrow(/planned day 1 is not valid/);
    expect(mutate((j) => (first(j.plans).outfitId = 7))).toThrow(/planned day 1 is not valid/);
    expect(mutate((j) => (first(j.plans).note = null))).toThrow(/planned day 1 is not valid/);
    expect(mutate((j) => delete first(j.plans).updatedAt)).toThrow(/planned day 1 is not valid/);
    expect(mutate((j) => Object.assign(first(j.plans), { outfitId: null, note: ' ' }))).toThrow(/planned day 1/);
    expect(mutate((j) => (j.plans = [first(j.plans), first(j.plans)]))).toThrow(/duplicate planned day ids/);
    expect(mutate((j) => (j.plans = 'nope' as unknown as Record<string, unknown>[]))).toThrow(/incomplete/);
  });
});

describe('styled looks in backups', () => {
  async function withLooks() {
    const ctx = await seeded();
    await ctx.plans.setPlan('2026-12-21', { outfitId: null, itemIds: [ctx.tee.id, ctx.shirt.id], note: '' });
    await ctx.plans.setPlan('2026-12-22', { outfitId: null, itemIds: [ctx.shirt.id], note: 'Brunch' });
    await ctx.plans.setPlan('2026-12-23', { outfitId: null, itemIds: [ctx.tee.id], note: '' });
    return ctx;
  }

  it('round-trips styled looks', async () => {
    const source = await withLooks();
    const text = JSON.stringify(await createBackup(source.db));
    const target = setup();

    await restoreBackup(target.db, parseBackup(text));

    const restored = await target.plans.listPlans('2026-01-01', '2027-12-31');
    expect(restored).toEqual(await source.plans.listPlans('2026-01-01', '2027-12-31'));
    expect(restored.map((p) => p.itemIds)).toEqual([[source.tee.id, source.shirt.id], [source.shirt.id], [source.tee.id]]);
  });

  it('exports looks without deleted items; emptied looks keep their note or are dropped', async () => {
    const source = await withLooks();
    await source.wardrobe.deleteItem(source.shirt.id);

    const backup = await createBackup(source.db);

    expect(backup.plans?.map((p) => [p.date, p.itemIds, p.note])).toEqual([
      ['2026-12-21', [source.tee.id], ''],
      ['2026-12-22', null, 'Brunch'],
      ['2026-12-23', [source.tee.id], ''],
    ]);
    expect(() => parseBackup(JSON.stringify(backup))).not.toThrow();
  });

  it('accepts plans from backups made before styled looks existed', async () => {
    const source = await withLooks();
    await source.plans.setPlan('2026-12-24', { outfitId: null, note: 'Gym' });
    const json = JSON.parse(JSON.stringify(await createBackup(source.db))) as { plans: Record<string, unknown>[] };
    json.plans = json.plans.filter((p) => p.itemIds === null);
    for (const plan of json.plans) delete plan.itemIds;
    const parsed = parseBackup(JSON.stringify(json));
    expect(parsed.plans?.map((p) => [p.date, p.itemIds, p.note])).toEqual([['2026-12-24', null, 'Gym']]);

    const target = setup();
    await restoreBackup(target.db, parsed);
    expect(await target.plans.listPlans('2026-12-24', '2026-12-24')).toMatchObject([{ itemIds: null, note: 'Gym' }]);
  });

  it('rejects damaged styled looks', async () => {
    const source = await withLooks();
    const valid = JSON.stringify(await createBackup(source.db));
    type Json = Record<string, unknown> & { plans: Record<string, unknown>[] };
    const mutate = (change: (json: Json) => void) => {
      const json = JSON.parse(valid) as Json;
      change(json);
      return () => parseBackup(JSON.stringify(json));
    };
    const look = (j: Json) => first(j.plans);

    expect(mutate((j) => (look(j).itemIds = ['ghost']))).toThrow(/planned day 1 is not valid/);
    expect(mutate((j) => (look(j).itemIds = []))).toThrow(/planned day 1 is not valid/);
    expect(mutate((j) => (look(j).itemIds = [source.tee.id, source.tee.id]))).toThrow(/planned day 1 is not valid/);
    expect(mutate((j) => (look(j).itemIds = [7]))).toThrow(/planned day 1 is not valid/);
    expect(mutate((j) => (look(j).itemIds = 'tee'))).toThrow(/planned day 1 is not valid/);
    expect(mutate((j) => (look(j).outfitId = first(j.outfits as { id: string }[]).id))).toThrow(
      /planned day 1 is not valid/,
    );
    expect(mutate(() => undefined)).not.toThrow();
  });
});

describe('backupFileName', () => {
  it('is dated', () => {
    expect(backupFileName(new Date('2026-12-18T10:00:00Z'))).toBe('wardrobe-backup-2026-12-18.json');
  });
});
