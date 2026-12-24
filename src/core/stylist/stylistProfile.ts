import { isEmptyStyleProfile, type InspirationPhoto, type StyleProfile } from '../models/styleProfile';
import { inspirationPalette } from '../services/inspirationPalette';
import type { StylistProfile } from './types';

/** The stylist's view of "My style", or null when the user has no answers and no inspiration photos. */
export function buildStylistProfile(
  profile: StyleProfile | null,
  photos: readonly Pick<InspirationPhoto, 'colors'>[],
): StylistProfile | null {
  const palette = inspirationPalette(photos);
  const answered = isEmptyStyleProfile(profile) ? null : profile;
  if (answered === null && palette.length === 0) return null;
  return { profile: answered, palette };
}
