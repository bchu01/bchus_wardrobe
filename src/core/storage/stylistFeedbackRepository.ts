import type { ItemId } from '../models/clothing';
import type { OutfitId } from '../models/outfit';
import { outfitFeedbackPrompt, outfitIdFromFeedback } from '../stylist/feedbackSignals';
import type { StylistFeedback } from '../stylist/types';
import { createId } from '../utils/id';
import type { WardrobeDatabase } from './database';
import { UnknownItemsError } from './outfitRepository';

/** Oldest entries beyond this are pruned on add so feedback can't grow without bound. */
export const MAX_STYLIST_FEEDBACK = 500;

export interface StylistFeedbackInput {
  itemIds: ItemId[];
  rating: 'up' | 'down';
  prompt: string;
}

/** An UnknownItemsError (so callers can handle both alike) with a feedback-specific message. */
export class UnknownFeedbackItemsError extends UnknownItemsError {
  constructor(missingIds: string[]) {
    super(missingIds);
    this.message = `Feedback references items that are not in the wardrobe: ${missingIds.join(', ')}`;
    this.name = 'UnknownFeedbackItemsError';
  }
}

export class InvalidFeedbackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidFeedbackError';
  }
}

/** Storage boundary for the smart stylist's 👍/👎 feedback. Entries only reference items in the wardrobe. */
export interface StylistFeedbackRepository {
  /** Newest first. */
  listFeedback(): Promise<StylistFeedback[]>;
  addFeedback(input: StylistFeedbackInput): Promise<StylistFeedback>;
  clearFeedback(): Promise<void>;
  /**
   * 👍/👎 for a saved outfit the user has tried. Replaces any earlier rating of that outfit
   * (null removes it). Stored as feedback with the `outfit:<id>` prompt marker.
   */
  rateOutfit(outfit: { id: OutfitId; itemIds: readonly ItemId[] }, rating: 'up' | 'down' | null): Promise<StylistFeedback | null>;
  /** The latest rating per rated outfit. */
  listOutfitRatings(): Promise<Map<OutfitId, 'up' | 'down'>>;
}

export class DexieStylistFeedbackRepository implements StylistFeedbackRepository {
  private readonly db: WardrobeDatabase;
  private readonly now: () => Date;

  constructor(db: WardrobeDatabase, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  listFeedback(): Promise<StylistFeedback[]> {
    return this.db.stylistFeedback.orderBy('createdAt').reverse().toArray();
  }

  addFeedback(input: StylistFeedbackInput): Promise<StylistFeedback> {
    const itemIds = [...new Set(input.itemIds)];
    const invalid = validate(itemIds, input.rating);
    if (invalid) return Promise.reject(invalid);
    return this.db.transaction('rw', this.db.stylistFeedback, this.db.items, () =>
      this.insert(itemIds, input.rating, input.prompt.trim()),
    );
  }

  rateOutfit(outfit: { id: OutfitId; itemIds: readonly ItemId[] }, rating: 'up' | 'down' | null): Promise<StylistFeedback | null> {
    if (!outfit.id) return Promise.reject(new InvalidFeedbackError('A rated outfit needs an id.'));
    const prompt = outfitFeedbackPrompt(outfit.id);
    const itemIds = [...new Set(outfit.itemIds)];
    if (rating !== null) {
      const invalid = validate(itemIds, rating);
      if (invalid) return Promise.reject(invalid);
    }
    return this.db.transaction('rw', this.db.stylistFeedback, this.db.items, async () => {
      const previous = await this.db.stylistFeedback.filter((f) => f.prompt === prompt).primaryKeys();
      // Remove the old rating first; if the insert fails the transaction rolls back and the
      // previous rating is kept.
      await this.db.stylistFeedback.bulkDelete(previous);
      if (rating === null) return null;
      const entry = await this.insert(itemIds, rating, prompt);
      return entry;
    });
  }

  async listOutfitRatings(): Promise<Map<OutfitId, 'up' | 'down'>> {
    const ratings = new Map<OutfitId, 'up' | 'down'>();
    // Newest first, so the first entry seen per outfit is its latest rating.
    for (const fb of await this.listFeedback()) {
      const id = outfitIdFromFeedback(fb);
      if (id !== null && !ratings.has(id)) ratings.set(id, fb.rating);
    }
    return ratings;
  }

  /** Inserts one entry and prunes beyond the cap. Must run inside a rw transaction on feedback + items. */
  private async insert(itemIds: ItemId[], rating: 'up' | 'down', prompt: string): Promise<StylistFeedback> {
    const found = await this.db.items.bulkGet(itemIds);
    const missing = itemIds.filter((_, i) => !found[i]);
    if (missing.length > 0) throw new UnknownFeedbackItemsError(missing);

    const entry: StylistFeedback = {
      id: createId(),
      itemIds,
      rating,
      prompt,
      createdAt: this.now().toISOString(),
    };
    await this.db.stylistFeedback.add(entry);

    const excess = (await this.db.stylistFeedback.count()) - MAX_STYLIST_FEEDBACK;
    if (excess > 0) {
      const oldest = await this.db.stylistFeedback.orderBy('createdAt').limit(excess).primaryKeys();
      await this.db.stylistFeedback.bulkDelete(oldest);
    }
    return entry;
  }

  async clearFeedback(): Promise<void> {
    await this.db.stylistFeedback.clear();
  }
}

function validate(itemIds: readonly ItemId[], rating: string): InvalidFeedbackError | null {
  if (itemIds.length === 0) return new InvalidFeedbackError('Feedback must reference at least one item.');
  if (rating !== 'up' && rating !== 'down') return new InvalidFeedbackError('Feedback rating must be "up" or "down".');
  return null;
}
