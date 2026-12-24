import { describe, expect, it } from 'vitest';
import {
  countOutfitRatings,
  FEEDBACK_HALF_LIFE_DAYS,
  feedbackDecay,
  feedbackWeight,
  OUTFIT_FEEDBACK_PREFIX,
  outfitFeedbackPrompt,
  outfitIdFromFeedback,
  setOverlap,
  TRIED_OUTFIT_WEIGHT,
} from '../src/core/stylist/feedbackSignals';

const NOW = Date.parse('2026-12-24T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

describe('feedback signals', () => {
  it('round-trips the outfit marker', () => {
    expect(outfitFeedbackPrompt('abc')).toBe(`${OUTFIT_FEEDBACK_PREFIX}abc`);
    expect(outfitIdFromFeedback({ prompt: outfitFeedbackPrompt('abc') })).toBe('abc');
    expect(outfitIdFromFeedback({ prompt: 'dinner outfit' })).toBeNull();
    expect(outfitIdFromFeedback({ prompt: OUTFIT_FEEDBACK_PREFIX })).toBeNull();
  });

  it('counts distinct rated outfits', () => {
    expect(countOutfitRatings([{ prompt: 'outfit:a' }, { prompt: 'outfit:a' }, { prompt: 'outfit:b' }, { prompt: 'x' }])).toBe(2);
  });

  it('decays with a half-life and treats bad or future dates as fresh', () => {
    expect(feedbackDecay(new Date(NOW).toISOString(), NOW)).toBe(1);
    expect(feedbackDecay(new Date(NOW - FEEDBACK_HALF_LIFE_DAYS * DAY).toISOString(), NOW)).toBeCloseTo(0.5);
    expect(feedbackDecay(new Date(NOW - 2 * FEEDBACK_HALF_LIFE_DAYS * DAY).toISOString(), NOW)).toBeCloseTo(0.25);
    expect(feedbackDecay('', NOW)).toBe(1);
    expect(feedbackDecay(new Date(NOW + DAY).toISOString(), NOW)).toBe(1);
  });

  it('weights tried outfits above suggestions and signs by rating', () => {
    const createdAt = new Date(NOW).toISOString();
    expect(feedbackWeight({ prompt: 'dinner', rating: 'up', createdAt }, NOW)).toBe(1);
    expect(feedbackWeight({ prompt: 'outfit:o1', rating: 'down', createdAt }, NOW)).toBe(-TRIED_OUTFIT_WEIGHT);
  });

  it('computes Jaccard overlap', () => {
    expect(setOverlap(new Set(['a', 'b', 'c']), new Set(['a', 'b', 'c', 'd']))).toBe(0.75);
    expect(setOverlap(new Set(), new Set())).toBe(0);
  });
});
