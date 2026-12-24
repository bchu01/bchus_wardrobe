/**
 * Contracts for the smart stylist (Phase 3, step 1).
 *
 * The stylist is offline and deterministic: a rules-based prompt parser turns text into
 * StyleConstraints, and a scorer picks REAL wardrobe items. All styling knowledge lives in an
 * updatable StyleRules data file (src/core/stylist/rules/), not in code, so rules can be revised
 * without touching the engine. Providers are replaceable (e.g. an optional local-model parser later).
 */
import type { Category, ClothingItem, ItemId, Season } from '../models/clothing';
import type { Outfit } from '../models/outfit';
import type { AiStyleAnalysis, PaletteColor, StyleProfile } from '../models/styleProfile';

/** 0 = lounge/athletic, 1 = casual, 2 = smart casual, 3 = formal. */
export type Formality = 0 | 1 | 2 | 3;

export interface FormalityRange {
  min: Formality;
  max: Formality;
}

// ---------------------------------------------------------------- Rules (data) ----

/** How a color behaves when combining. Names are lowercase and match item color values. */
export interface ColorProfile {
  name: string;
  /** Other spellings users might type, e.g. "grey" for "gray", "camel" for "beige". */
  aliases: string[];
  /** Neutrals (black, white, grey, navy, beige, denim…) go with almost anything. */
  neutral: boolean;
  /** Hue angle 0–359 on the color wheel, or null for neutrals without a meaningful hue. */
  hue: number | null;
  /** Rough lightness, used for contrast rules. */
  lightness: 'light' | 'mid' | 'dark';
  temperature: 'warm' | 'cool' | 'neutral';
}

export interface ColorHarmonyRules {
  /** Max number of distinct non-neutral colors before an outfit reads as busy. */
  maxAccentColors: number;
  /** Hue difference (degrees) within which two colors count as analogous. */
  analogousWithin: number;
  /** Hue difference (degrees) around 180 within which two colors count as complementary. */
  complementaryTolerance: number;
  /** Explicit pairs that work well regardless of hue math, e.g. ["navy", "burgundy"]. */
  goodPairs: [string, string][];
  /** Explicit pairs to avoid, e.g. ["red", "pink"] (only when both are accents). */
  avoidPairs: [string, string][];
}

/** Infers an item's formality from its styles, category and words in its name/tags/notes. */
export interface FormalityRules {
  /** Item style value → formality, e.g. { casual: 1, smart: 2, formal: 3, lounge: 0 }. */
  byStyle: Record<string, Formality>;
  /** Keyword in an item's name/tags/notes → formality, e.g. { blazer: 2, hoodie: 0, sneakers: 1 }. */
  byKeyword: Record<string, Formality>;
  /** Fallback per category when nothing else matches. */
  byCategory: Partial<Record<Category, Formality>>;
  /** Formality assumed when nothing matches at all. */
  default: Formality;
}

export interface OccasionRule {
  /** Stable id, e.g. "dinner". */
  id: string;
  label: string;
  /** Words/phrases in a prompt that mean this occasion (lowercase). */
  keywords: string[];
  formality: FormalityRange;
  /** Item styles/keywords that fit this occasion (boost) or clash with it (penalty). */
  preferKeywords: string[];
  avoidKeywords: string[];
  /** Seasons implied by the occasion, if any (e.g. "beach" → summer). */
  seasons: Season[];
  /** Categories the look should include when owned (e.g. "hike" → shoes). */
  requireCategories: Category[];
  /** Short tip shown with suggestions, written in our own words. */
  tip: string;
}

/** Aesthetic words like "minimalist", "monochrome", "colorful", "edgy". */
export interface StyleWordRule {
  id: string;
  label: string;
  keywords: string[];
  /** Cap on pieces (e.g. minimalist → 4), or null. */
  maxPieces: number | null;
  /** Prefer outfits made only of neutrals. */
  preferNeutrals: boolean;
  /** Override for the max number of accent colors, or null to use the default. */
  maxAccentColors: number | null;
  /** All pieces in one color family (monochrome / tonal). */
  monochrome: boolean;
  preferKeywords: string[];
  avoidKeywords: string[];
  formality: FormalityRange | null;
  tip: string;
}

export interface CompositionRules {
  /** Default upper bound on pieces in a suggestion. */
  maxPieces: number;
  /** Leather goods should match (belt ↔ shoes) when both are present: keyword groups like ["brown","tan","cognac"]. */
  matchingLeatherGroups: string[][];
  /** Seasons in which a mid/outer layer is encouraged. */
  layerSeasons: Season[];
  /** Seasons in which heavy layers are discouraged. */
  lightSeasons: Season[];
}

/** Relative weight of each scoring component (any non-negative numbers; they're normalised). */
export interface ScoreWeights {
  colorHarmony: number;
  formalityFit: number;
  seasonFit: number;
  styleMatch: number;
  occasionKeywords: number;
  feedback: number;
  novelty: number;
  /** The user's "My style" profile and inspiration palette (applies only when they have one). */
  profile: number;
}

/**
 * How the last AI analysis of the style album ("My style") steers the offline stylist. Album
 * signals are deliberately a little weaker than what the user said in the survey.
 */
export interface StyleAlbumRules {
  /** An album color's pull relative to a survey favorite color (1 = as strong). */
  colorStrength: number;
  /** Share of a look's pieces matching an album keyword at which the keyword signal is full. */
  keywordFullShare: number;
  /** Pick-weight multiplier for pieces matching an album keyword when sampling looks. */
  keywordPickFactor: number;
}

export interface StyleSource {
  title: string;
  url: string;
}

/** The complete, versioned, updatable rule set the stylist refers to. */
export interface StyleRules {
  /** Increase whenever the rules change. */
  version: number;
  /** ISO date of the last update. */
  updated: string;
  colors: ColorProfile[];
  harmony: ColorHarmonyRules;
  formality: FormalityRules;
  occasions: OccasionRule[];
  styleWords: StyleWordRule[];
  /** Prompt words that imply a season, e.g. { winter: ["cold", "snow"], summer: ["hot", "beach"] }. */
  seasonKeywords: Record<Season, string[]>;
  /** Prompt words that mean a category, e.g. { bottoms: ["pants", "jeans", "trousers"] } (for "style these pants"). */
  categoryKeywords: Partial<Record<Category, string[]>>;
  composition: CompositionRules;
  weights: ScoreWeights;
  styleAlbum: StyleAlbumRules;
  /** Where the practices came from (summarised in our own words). */
  sources: StyleSource[];
}

// ---------------------------------------------------------------- Requests ----

/** What the parser understood from a prompt. Everything optional; an empty prompt means "anything". */
export interface StyleConstraints {
  occasionId: string | null;
  formality: FormalityRange | null;
  seasons: Season[];
  styleWordIds: string[];
  /** Colors the user asked for / asked to avoid (canonical color names). */
  includeColors: string[];
  avoidColors: string[];
  /** Categories mentioned as the anchor ("style these pants" → bottoms). */
  anchorCategories: Category[];
  excludeCategories: Category[];
  maxPieces: number | null;
  /** Prompt words that didn't match any rule (shown so the user knows what was ignored). */
  unmatched: string[];
}

export interface StylistRequest {
  prompt: string;
  /** Items the user picked to build around ("style these pants"). Always included. */
  anchorItemIds: ItemId[];
  /** Items that must not appear (e.g. the piece being replaced). */
  excludeItemIds: ItemId[];
  /** Items to keep from a previous suggestion when replacing one piece. Always included. */
  lockedItemIds: ItemId[];
  /** How many alternative suggestions to return (1–5). */
  count: number;
}

export interface StylistFeedback {
  id: string;
  /** The suggestion's items. */
  itemIds: ItemId[];
  rating: 'up' | 'down';
  prompt: string;
  createdAt: string;
}

export interface StylistContext {
  wardrobe: readonly ClothingItem[];
  savedOutfits: readonly Outfit[];
  feedback: readonly StylistFeedback[];
  /** Item sets suggested recently in this session, to avoid repeats. */
  recent: readonly (readonly ItemId[])[];
  /** "My style": survey answers and the inspiration photos' palette. Absent/null = no profile. */
  profile?: StylistProfile | null;
}

/** What the stylist knows about the user's taste beyond ratings (see core/models/styleProfile). */
export interface StylistProfile {
  profile: StyleProfile | null;
  /** Combined palette of the inspiration photos (inspirationPalette), largest share first. */
  palette: readonly PaletteColor[];
  /** The last one-time AI analysis of the style album, or null when it was never run. */
  ai: AiStyleAnalysis | null;
}

export interface Suggestion {
  /** Real wardrobe item ids, validated against the wardrobe. */
  itemIds: ItemId[];
  /** 0–1, higher is better. */
  score: number;
  /** Short human-readable reasons, e.g. "Navy and cream: easy neutral palette". */
  reasons: string[];
}

export type StylistResult =
  | { ok: true; constraints: StyleConstraints; suggestions: Suggestion[]; notes: string[] }
  | { ok: false; reason: 'empty-wardrobe' | 'nothing-matches'; constraints: StyleConstraints; message: string };

/** A replaceable styling engine. The default is the offline rules stylist. */
export interface StylistProvider {
  readonly id: string;
  readonly label: string;
  suggest(request: StylistRequest, context: StylistContext, random?: () => number): Promise<StylistResult>;
}
