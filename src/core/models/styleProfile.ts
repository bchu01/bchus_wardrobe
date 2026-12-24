/**
 * "My style": what the user told the smart stylist about their taste (picture survey) plus
 * inspiration photos (e.g. pins or screenshots saved from Pinterest) analysed on this device.
 * Everything stays local; nothing here is uploaded.
 */

/** Same scale as the stylist's Formality: 0 lounge, 1 casual, 2 smart casual, 3 dressy. */
export type StyleFormality = 0 | 1 | 2 | 3;

export const STYLE_FORMALITY_LEVELS: readonly StyleFormality[] = [0, 1, 2, 3];

export const STYLE_FORMALITY_LABELS: Record<StyleFormality, string> = {
  0: 'Lounge',
  1: 'Casual',
  2: 'Smart casual',
  3: 'Dressy',
};

export interface StyleProfile {
  /** Canonical color names the user loves. Never overlaps `avoidColors`. */
  favoriteColors: string[];
  /** Canonical color names the user avoids. */
  avoidColors: string[];
  /** Aesthetic ids from the style rules' `styleWords` (e.g. "minimalist"). */
  styleWords: string[];
  /** How dressed up the user usually is, or null when not answered. */
  formalityLean: StyleFormality | null;
  /** Latest online album analysis, when the user ran one (opt-in). Absent on older records. */
  ai?: AiStyleAnalysis | null;
  updatedAt: string;
}

/** Primary key of the single stored profile record. */
export const STYLE_PROFILE_KEY = 'me';

/** The stored row: the profile plus its fixed key. */
export interface StoredStyleProfile extends StyleProfile {
  key: typeof STYLE_PROFILE_KEY;
}

export interface PaletteColor {
  /** Canonical color name (a COLOR_SWATCHES key). */
  name: string;
  /** 0–1 share. */
  share: number;
}

export type InspirationId = string;

export interface InspirationPhoto {
  id: InspirationId;
  /** Downscaled JPEG (long edge ≤ INSPIRATION_MAX_EDGE). The original file is not kept. */
  blob: Blob;
  thumbnail: Blob;
  width: number;
  height: number;
  /** Dominant clothing-relevant colors found in the photo, largest share first. */
  colors: PaletteColor[];
  createdAt: string;
}

export const INSPIRATION_MAX_EDGE = 1280;
/** Upper bound on stored inspiration photos, so storage stays reasonable on a phone. */
export const MAX_INSPIRATION_PHOTOS = 60;
/** Caps on list lengths so a damaged record can't grow without bound. */
export const MAX_PROFILE_COLORS = 40;
export const MAX_PROFILE_STYLE_WORDS = 20;

export function isStyleFormality(value: unknown): value is StyleFormality {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

export interface NormalizeProfileOptions {
  /** When given, colors outside this set are dropped. */
  knownColors?: ReadonlySet<string>;
  /** When given, style word ids outside this set are dropped. */
  knownStyleWords?: ReadonlySet<string>;
}

const cleanList = (values: readonly string[], known: ReadonlySet<string> | undefined, max: number): string[] =>
  [...new Set(values.map((v) => v.toLowerCase().trim().replace(/\s+/g, ' ')).filter((v) => v.length > 0))]
    .filter((v) => !known || known.has(v))
    .slice(0, max);

/**
 * Lowercases, trims and de-duplicates every list, drops unknown values when known sets are given,
 * and keeps a color out of favorites when it is also avoided (avoid is the stronger statement).
 */
export function normalizeStyleProfile(
  input: Omit<StyleProfile, 'updatedAt'> & { updatedAt?: string },
  updatedAt: string,
  options: NormalizeProfileOptions = {},
): StyleProfile {
  const avoidColors = cleanList(input.avoidColors, options.knownColors, MAX_PROFILE_COLORS);
  const avoided = new Set(avoidColors);
  const favoriteColors = cleanList(input.favoriteColors, options.knownColors, MAX_PROFILE_COLORS).filter(
    (c) => !avoided.has(c),
  );
  return {
    favoriteColors,
    avoidColors,
    styleWords: cleanList(input.styleWords, options.knownStyleWords, MAX_PROFILE_STYLE_WORDS),
    formalityLean: isStyleFormality(input.formalityLean) ? input.formalityLean : null,
    updatedAt,
  };
}

/** True when the profile says nothing (no answers at all). */
export function isEmptyStyleProfile(profile: StyleProfile | null): boolean {
  return (
    profile === null ||
    (profile.favoriteColors.length === 0 &&
      profile.avoidColors.length === 0 &&
      profile.styleWords.length === 0 &&
      profile.formalityLean === null)
  );
}

export function emptyStyleProfile(updatedAt: string): StyleProfile {
  return { favoriteColors: [], avoidColors: [], styleWords: [], formalityLean: null, updatedAt };
}

/* ---------- One-time online AI analysis of the style album (opt-in) ---------- */

/**
 * Result of the optional, user-triggered online analysis of the inspiration album. Produced once per
 * run (never in the background) and stored with the profile, so every later suggestion works offline.
 * Item ids are validated against the real wardrobe before storing; unknown ids are dropped.
 */
export interface AiStyleAnalysis {
  /** ISO time the analysis ran. */
  analyzedAt: string;
  /** Model id that produced it, e.g. "claude-opus-5-6". */
  model: string;
  /** How many album photos were sent. */
  photoCount: number;
  /** 1–3 sentence description of the user's style, in plain words. */
  summary: string;
  /** Aesthetic ids from the style rules' `styleWords` that fit the album (known ids only). */
  styleWords: string[];
  /** Canonical color names (COLOR_SWATCHES keys), most characteristic first. */
  colors: string[];
  /** Short lowercase garment / silhouette / fabric keywords seen often, e.g. "wide-leg", "linen", "loafers". */
  keywords: string[];
  formalityLean: StyleFormality | null;
  /** Recurring outfit recipes, e.g. "fitted knit + wide-leg trousers + loafers". */
  formulas: AiOutfitFormula[];
  /** Pieces worth buying that fit the album and pair with what the user owns. */
  shoppingList: AiShoppingSuggestion[];
}

export interface AiOutfitFormula {
  /** Short name, e.g. "Relaxed tailoring". */
  name: string;
  /** Plain-words recipe, e.g. "Cream knit, wide-leg trousers, brown loafers". */
  description: string;
  /** Keywords per piece used to match owned items offline, e.g. ["knit", "wide-leg", "loafers"]. */
  pieceKeywords: string[];
  /** Owned items (real ids) that already fit this formula. */
  ownedItemIds: string[];
}

export interface AiShoppingSuggestion {
  /** e.g. "Brown suede loafers". */
  name: string;
  /** A wardrobe Category value (tops, bottoms, outerwear, shoes, hats, belts, accessories, other). */
  category: string;
  /** Canonical color name or null. */
  color: string | null;
  /** Why it fits the album, one sentence. */
  reason: string;
  /** Owned items (real ids) it would pair with. */
  pairsWithItemIds: string[];
}
