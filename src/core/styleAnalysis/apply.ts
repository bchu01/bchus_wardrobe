import type { AiStyleAnalysis, StyleProfile } from '../models/styleProfile';
import type { StyleProfileInput } from '../storage/styleProfileRepository';

/**
 * The profile to save when the user applies an analysis. With `mergeIntoAnswers`, the analysis' colors and
 * aesthetics are added after the user's own answers, and its formality fills in only an unanswered question.
 * Avoided colors are never changed, and an avoided color is never added to favorites.
 */
export function applyAnalysis(
  current: StyleProfile | null,
  ai: AiStyleAnalysis,
  mergeIntoAnswers: boolean,
): StyleProfileInput {
  const base: StyleProfileInput = {
    favoriteColors: current?.favoriteColors ?? [],
    avoidColors: current?.avoidColors ?? [],
    styleWords: current?.styleWords ?? [],
    formalityLean: current?.formalityLean ?? null,
    ai,
  };
  if (!mergeIntoAnswers) return base;
  const avoided = new Set(base.avoidColors);
  return {
    ...base,
    favoriteColors: [...new Set([...base.favoriteColors, ...ai.colors.filter((c) => !avoided.has(c))])],
    styleWords: [...new Set([...base.styleWords, ...ai.styleWords])],
    formalityLean: base.formalityLean ?? ai.formalityLean,
  };
}
