import type { ItemId } from '../models/clothing';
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
    if (itemIds.length === 0) return Promise.reject(new InvalidFeedbackError('Feedback must reference at least one item.'));
    if (input.rating !== 'up' && input.rating !== 'down') {
      return Promise.reject(new InvalidFeedbackError('Feedback rating must be "up" or "down".'));
    }
    return this.db.transaction('rw', this.db.stylistFeedback, this.db.items, async () => {
      const found = await this.db.items.bulkGet(itemIds);
      const missing = itemIds.filter((_, i) => !found[i]);
      if (missing.length > 0) throw new UnknownFeedbackItemsError(missing);

      const entry: StylistFeedback = {
        id: createId(),
        itemIds,
        rating: input.rating,
        prompt: input.prompt.trim(),
        createdAt: this.now().toISOString(),
      };
      await this.db.stylistFeedback.add(entry);

      const excess = (await this.db.stylistFeedback.count()) - MAX_STYLIST_FEEDBACK;
      if (excess > 0) {
        const oldest = await this.db.stylistFeedback.orderBy('createdAt').limit(excess).primaryKeys();
        await this.db.stylistFeedback.bulkDelete(oldest);
      }
      return entry;
    });
  }

  async clearFeedback(): Promise<void> {
    await this.db.stylistFeedback.clear();
  }
}
