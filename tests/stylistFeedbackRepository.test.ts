import { afterEach, describe, expect, it } from 'vitest';
import type { ClothingItemDraft } from '../src/core/models/clothing';
import { WardrobeDatabase } from '../src/core/storage/database';
import { UnknownItemsError } from '../src/core/storage/outfitRepository';
import {
  DexieStylistFeedbackRepository,
  InvalidFeedbackError,
  MAX_STYLIST_FEEDBACK,
  UnknownFeedbackItemsError,
} from '../src/core/storage/stylistFeedbackRepository';
import { outfitFeedbackPrompt } from '../src/core/stylist/feedbackSignals';
import { DexieWardrobeRepository, type ProcessedImage } from '../src/core/storage/wardrobeRepository';
import { first } from './fixtures';

const openDatabases: WardrobeDatabase[] = [];
let counter = 0;

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((db) => db.delete()));
});

function setup() {
  counter += 1;
  let t = Date.parse('2026-01-01T00:00:00Z');
  const now = () => new Date((t += 1000));
  const db = new WardrobeDatabase(`feedback-test-${counter}`);
  openDatabases.push(db);
  return { db, wardrobe: new DexieWardrobeRepository(db, now), feedback: new DexieStylistFeedbackRepository(db, now) };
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

const draft = (name: string): ClothingItemDraft => ({
  name,
  category: 'tops',
  layer: null,
  colors: [],
  seasons: [],
  styles: [],
  tags: [],
  notes: '',
});

async function addItem(wardrobe: DexieWardrobeRepository, name: string): Promise<string> {
  return (await wardrobe.addItem(draft(name), image())).id;
}

describe('DexieStylistFeedbackRepository', () => {
  it('stores feedback and lists newest first', async () => {
    const { wardrobe, feedback } = setup();
    const tee = await addItem(wardrobe, 'Tee');
    const jeans = await addItem(wardrobe, 'Jeans');

    const a = await feedback.addFeedback({ itemIds: [tee, jeans], rating: 'up', prompt: '  dinner outfit ' });
    const b = await feedback.addFeedback({ itemIds: [jeans], rating: 'down', prompt: '' });

    expect(a).toMatchObject({ itemIds: [tee, jeans], rating: 'up', prompt: 'dinner outfit' });
    expect(typeof a.id).toBe('string');
    expect((await feedback.listFeedback()).map((f) => f.id)).toEqual([b.id, a.id]);
  });

  it('dedupes item ids', async () => {
    const { wardrobe, feedback } = setup();
    const tee = await addItem(wardrobe, 'Tee');
    const entry = await feedback.addFeedback({ itemIds: [tee, tee], rating: 'up', prompt: '' });
    expect(entry.itemIds).toEqual([tee]);
  });

  it('rejects empty item lists and invalid ratings', async () => {
    const { wardrobe, feedback } = setup();
    const tee = await addItem(wardrobe, 'Tee');
    await expect(feedback.addFeedback({ itemIds: [], rating: 'up', prompt: '' })).rejects.toBeInstanceOf(InvalidFeedbackError);
    const badRating = { itemIds: [tee], rating: 'meh', prompt: '' } as unknown as Parameters<typeof feedback.addFeedback>[0];
    await expect(feedback.addFeedback(badRating)).rejects.toBeInstanceOf(InvalidFeedbackError);
    expect(await feedback.listFeedback()).toEqual([]);
  });

  it('rejects item ids that are not in the wardrobe without writing', async () => {
    const { wardrobe, feedback } = setup();
    const tee = await addItem(wardrobe, 'Tee');
    const attempt = feedback.addFeedback({ itemIds: [tee, 'ghost'], rating: 'up', prompt: '' });
    await expect(attempt).rejects.toBeInstanceOf(UnknownFeedbackItemsError);
    await expect(attempt).rejects.toBeInstanceOf(UnknownItemsError);
    await expect(attempt).rejects.toMatchObject({ missingIds: ['ghost'] });
    expect(await feedback.listFeedback()).toEqual([]);
  });

  it(`keeps only the newest ${MAX_STYLIST_FEEDBACK} entries`, async () => {
    const { db, wardrobe, feedback } = setup();
    const tee = await addItem(wardrobe, 'Tee');
    // Seed directly up to the cap (fast), then add through the repository to trigger pruning.
    await db.stylistFeedback.bulkAdd(
      Array.from({ length: MAX_STYLIST_FEEDBACK }, (_, i) => ({
        id: `old-${i}`,
        itemIds: [tee],
        rating: 'up' as const,
        prompt: '',
        createdAt: new Date(Date.parse('2025-01-01T00:00:00Z') + i * 1000).toISOString(),
      })),
    );

    const added = await feedback.addFeedback({ itemIds: [tee], rating: 'down', prompt: 'newest' });

    const all = await feedback.listFeedback();
    expect(all).toHaveLength(MAX_STYLIST_FEEDBACK);
    expect(first(all).id).toBe(added.id);
    expect(all.some((f) => f.id === 'old-0')).toBe(false);
    expect(all.some((f) => f.id === 'old-1')).toBe(true);
  });

  it('clears all feedback', async () => {
    const { wardrobe, feedback } = setup();
    const tee = await addItem(wardrobe, 'Tee');
    await feedback.addFeedback({ itemIds: [tee], rating: 'up', prompt: '' });
    await feedback.clearFeedback();
    expect(await feedback.listFeedback()).toEqual([]);
  });

  it('drops a deleted item from feedback and removes entries left empty', async () => {
    const { wardrobe, feedback } = setup();
    const tee = await addItem(wardrobe, 'Tee');
    const jeans = await addItem(wardrobe, 'Jeans');
    const both = await feedback.addFeedback({ itemIds: [tee, jeans], rating: 'up', prompt: '' });
    await feedback.addFeedback({ itemIds: [tee], rating: 'down', prompt: '' });
    const jeansOnly = await feedback.addFeedback({ itemIds: [jeans], rating: 'up', prompt: '' });

    await wardrobe.deleteItem(tee);

    const remaining = await feedback.listFeedback();
    expect(remaining.map((f) => f.id)).toEqual([jeansOnly.id, both.id]);
    expect(remaining.find((f) => f.id === both.id)?.itemIds).toEqual([jeans]);
  });

  describe('tried-outfit ratings', () => {
    it('replaces an earlier rating instead of duplicating it', async () => {
      const { wardrobe, feedback } = setup();
      const tee = await addItem(wardrobe, 'Tee');
      const jeans = await addItem(wardrobe, 'Jeans');
      const outfit = { id: 'o1', itemIds: [tee, jeans] };

      const first_ = await feedback.rateOutfit(outfit, 'up');
      const second = await feedback.rateOutfit(outfit, 'down');

      expect(first_).toMatchObject({ itemIds: [tee, jeans], rating: 'up', prompt: outfitFeedbackPrompt('o1') });
      const all = await feedback.listFeedback();
      expect(all.map((f) => f.id)).toEqual([second?.id]);
      expect(await feedback.listOutfitRatings()).toEqual(new Map([['o1', 'down']]));
    });

    it('removes a rating with null and leaves suggestion feedback alone', async () => {
      const { wardrobe, feedback } = setup();
      const tee = await addItem(wardrobe, 'Tee');
      const suggestion = await feedback.addFeedback({ itemIds: [tee], rating: 'up', prompt: 'casual' });
      await feedback.rateOutfit({ id: 'o1', itemIds: [tee] }, 'up');
      await feedback.rateOutfit({ id: 'o2', itemIds: [tee] }, 'down');

      expect(await feedback.rateOutfit({ id: 'o1', itemIds: [tee] }, null)).toBeNull();

      expect(await feedback.listOutfitRatings()).toEqual(new Map([['o2', 'down']]));
      expect((await feedback.listFeedback()).some((f) => f.id === suggestion.id)).toBe(true);
    });

    it('rejects unknown items and keeps the previous rating', async () => {
      const { wardrobe, feedback } = setup();
      const tee = await addItem(wardrobe, 'Tee');
      await feedback.rateOutfit({ id: 'o1', itemIds: [tee] }, 'up');

      const attempt = feedback.rateOutfit({ id: 'o1', itemIds: [tee, 'ghost'] }, 'down');
      await expect(attempt).rejects.toBeInstanceOf(UnknownFeedbackItemsError);
      expect(await feedback.listOutfitRatings()).toEqual(new Map([['o1', 'up']]));
      await expect(feedback.rateOutfit({ id: 'o1', itemIds: [] }, 'up')).rejects.toBeInstanceOf(InvalidFeedbackError);
    });

    it('still enforces the cap', async () => {
      const { db, wardrobe, feedback } = setup();
      const tee = await addItem(wardrobe, 'Tee');
      await db.stylistFeedback.bulkAdd(
        Array.from({ length: MAX_STYLIST_FEEDBACK }, (_, i) => ({
          id: `old-${i}`,
          itemIds: [tee],
          rating: 'up' as const,
          prompt: '',
          createdAt: new Date(Date.parse('2025-01-01T00:00:00Z') + i * 1000).toISOString(),
        })),
      );

      await feedback.rateOutfit({ id: 'o1', itemIds: [tee] }, 'up');

      const all = await feedback.listFeedback();
      expect(all).toHaveLength(MAX_STYLIST_FEEDBACK);
      expect(first(all).prompt).toBe(outfitFeedbackPrompt('o1'));
      expect(all.some((f) => f.id === 'old-0')).toBe(false);
    });
  });
});
