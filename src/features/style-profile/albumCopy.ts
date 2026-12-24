import type { AiStyleAnalysis } from '../../core/models/styleProfile';

/** "Dec 24, 2026" in the user's locale, or "an unknown date" for a malformed timestamp. */
export function analysisDate(ai: Pick<AiStyleAnalysis, 'analyzedAt'>): string {
  const date = new Date(ai.analyzedAt);
  return Number.isNaN(date.getTime()) ? 'an unknown date' : date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

/** Honest source line for anything driven by the stored analysis (it is not re-run automatically). */
export function albumSourceNote(ai: Pick<AiStyleAnalysis, 'analyzedAt'>): string {
  return `Based on your last style album analysis (${analysisDate(ai)}).`;
}
