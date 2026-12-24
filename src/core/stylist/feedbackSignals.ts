/**
 * Pure helpers for stylist feedback.
 *
 * Two kinds of 👍/👎 share the stylistFeedback table (no schema change):
 * - Suggestion ratings from Style me: `prompt` is the user's request text.
 * - Tried-outfit ratings from a saved outfit ("Tried it?"): `prompt` is the marker
 *   `outfit:<outfitId>` and `itemIds` are the outfit's pieces when it was rated.
 *
 * Tried-outfit ratings count more because the user actually wore the look, and all feedback
 * fades mildly with age so tastes can change.
 */
import type { ItemId } from '../models/clothing';
import type { OutfitId } from '../models/outfit';
import type { StylistFeedback } from './types';

export const OUTFIT_FEEDBACK_PREFIX = 'outfit:';

/** Weight of a tried-outfit rating relative to a suggestion rating (1). */
export const TRIED_OUTFIT_WEIGHT = 2;

/** Feedback loses half its influence after this many days. */
export const FEEDBACK_HALF_LIFE_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

export function outfitFeedbackPrompt(outfitId: OutfitId): string {
  return `${OUTFIT_FEEDBACK_PREFIX}${outfitId}`;
}

/** The rated outfit's id for a tried-outfit rating, or null for a suggestion rating. */
export function outfitIdFromFeedback(feedback: Pick<StylistFeedback, 'prompt'>): OutfitId | null {
  if (!feedback.prompt.startsWith(OUTFIT_FEEDBACK_PREFIX)) return null;
  const id = feedback.prompt.slice(OUTFIT_FEEDBACK_PREFIX.length);
  return id.length > 0 ? id : null;
}

/** Number of distinct outfits with a tried-outfit rating. */
export function countOutfitRatings(feedback: readonly Pick<StylistFeedback, 'prompt'>[]): number {
  const ids = new Set<OutfitId>();
  for (const fb of feedback) {
    const id = outfitIdFromFeedback(fb);
    if (id !== null) ids.add(id);
  }
  return ids.size;
}

/** 0.5^(age / half-life). Missing/invalid or future dates count as fresh (1). */
export function feedbackDecay(createdAt: string, now: number): number {
  const time = Date.parse(createdAt);
  if (Number.isNaN(time)) return 1;
  const ageDays = Math.max(0, now - time) / DAY_MS;
  return 0.5 ** (ageDays / FEEDBACK_HALF_LIFE_DAYS);
}

/**
 * Signed influence of one feedback entry: +/- for 👍/👎, ×TRIED_OUTFIT_WEIGHT for tried
 * outfits, × age decay.
 */
export function feedbackWeight(feedback: Pick<StylistFeedback, 'prompt' | 'rating' | 'createdAt'>, now: number): number {
  const sign = feedback.rating === 'up' ? 1 : -1;
  const source = outfitIdFromFeedback(feedback) === null ? 1 : TRIED_OUTFIT_WEIGHT;
  return sign * source * feedbackDecay(feedback.createdAt, now);
}

/** Jaccard overlap of two item sets (0–1). */
export function setOverlap(a: ReadonlySet<ItemId>, b: ReadonlySet<ItemId>): number {
  let shared = 0;
  for (const id of a) if (b.has(id)) shared += 1;
  const union = a.size + b.size - shared;
  return union === 0 ? 0 : shared / union;
}
