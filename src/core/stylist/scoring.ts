/**
 * Pure scoring functions for the offline rules stylist.
 *
 * Every function here reads styling knowledge from a StyleRules object (data), never from
 * hard-coded fashion facts, so the rules file can be revised without touching this code.
 * The only built-in fallback is NEUTRAL_COLORS for item colors the rules don't know.
 */
import type { Category, ClothingItem, ItemId, Season } from '../models/clothing';
import { slotForItem } from '../models/outfit';
import { NEUTRAL_COLORS } from '../services/outfitGenerator';
import { feedbackWeight, setOverlap } from './feedbackSignals';
import type {
  ColorProfile,
  Formality,
  FormalityRange,
  OccasionRule,
  StyleConstraints,
  StyleRules,
  StyleWordRule,
  StylistContext,
  StylistProfile,
} from './types';

// ---------------------------------------------------------------- Text helpers ----

/** Lowercase words of a text; anything that isn't a letter or digit separates words. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0);
}

/** Very small plural folding ("shoes" → "shoe", "jeans" → "jean"; "dress" stays). */
export function stem(word: string): string {
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}

/** True when the phrase's words appear consecutively in `tokens` (both already stemmed). */
export function containsPhrase(tokens: readonly string[], phrase: readonly string[]): boolean {
  if (phrase.length === 0 || phrase.length > tokens.length) return false;
  for (let i = 0; i + phrase.length <= tokens.length; i += 1) {
    if (phrase.every((word, j) => tokens[i + j] === word)) return true;
  }
  return false;
}

const stemPhrase = (phrase: string): string[] => tokenize(phrase).map(stem);

export const capitalize = (text: string): string => (text ? `${text[0]?.toUpperCase() ?? ''}${text.slice(1)}` : text);

/** "a", "a and b", "a, b and c". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1] ?? ''}`;
}

// ---------------------------------------------------------------- Colors ----

const colorIndexCache = new WeakMap<StyleRules, Map<string, ColorProfile>>();

const normalizeColorName = (name: string): string => name.toLowerCase().trim().replace(/\s+/g, ' ');

/** Case-insensitive lookup of a color profile by its name or any alias. */
export function findColorProfile(rules: StyleRules, name: string): ColorProfile | null {
  let index = colorIndexCache.get(rules);
  if (!index) {
    index = new Map();
    for (const profile of rules.colors) {
      for (const alias of profile.aliases) {
        const key = normalizeColorName(alias);
        if (!index.has(key)) index.set(key, profile);
      }
    }
    // Canonical names win over aliases.
    for (const profile of rules.colors) index.set(normalizeColorName(profile.name), profile);
    colorIndexCache.set(rules, index);
  }
  return index.get(normalizeColorName(name)) ?? null;
}

/** The rules' canonical name for a color (aliases folded), or the cleaned-up name when unknown. */
export function canonicalColor(rules: StyleRules, name: string): string {
  return findColorProfile(rules, name)?.name ?? normalizeColorName(name);
}

export function isNeutralColor(rules: StyleRules, name: string): boolean {
  const profile = findColorProfile(rules, name);
  return profile ? profile.neutral : NEUTRAL_COLORS.has(normalizeColorName(name));
}

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

function pairListed(list: readonly [string, string][], a: string, b: string, rules: StyleRules): boolean {
  return list.some(([x, y]) => {
    const cx = canonicalColor(rules, x);
    const cy = canonicalColor(rules, y);
    return (cx === a && cy === b) || (cx === b && cy === a);
  });
}

export type HarmonyRelation =
  | 'none'
  | 'neutral'
  | 'single-accent'
  | 'tonal'
  | 'classic-pair'
  | 'analogous'
  | 'complementary'
  | 'mixed'
  | 'clashing'
  | 'busy';

export interface ColorHarmony {
  /** 0–1, higher is more harmonious. */
  score: number;
  /** Distinct canonical non-neutral colors, in item order. */
  accents: string[];
  neutrals: string[];
  /** All colors belong to one family (one color, all achromatic, or all within analogous range). */
  monochrome: boolean;
  relation: HarmonyRelation;
  /** A short positive explanation, or null when there's nothing nice to say. */
  reason: string | null;
}

/**
 * Color harmony of a set of items.
 * - Neutrals are free; items without colors are ignored.
 * - Accent pairs score by the rules: avoidPairs (bad), goodPairs (great), analogous/complementary
 *   hues (good), unrelated hues (so-so). More accents than `maxAccent` is penalised.
 * - A monochrome/tonal palette always scores well.
 */
export function colorHarmony(items: readonly ClothingItem[], rules: StyleRules, maxAccent: number): ColorHarmony {
  const colors = [...new Set(items.flatMap((i) => i.colors.map((c) => canonicalColor(rules, c))))].filter((c) => c);
  const accents = colors.filter((c) => !isNeutralColor(rules, c));
  const neutrals = colors.filter((c) => isNeutralColor(rules, c));
  const profiles = colors.map((c) => findColorProfile(rules, c));
  const hues = profiles.map((p) => p?.hue ?? null);
  const knownHues = hues.filter((h): h is number => h !== null);

  // A one-color "tonal" look needs at least two pieces that actually carry a color; a single
  // colored piece next to pieces with no color set says nothing about the palette.
  const coloredPieces = items.filter((i) => i.colors.some((c) => canonicalColor(rules, c))).length;
  const monochrome =
    (colors.length === 1 && coloredPieces >= 2) ||
    (colors.length > 1 && profiles.every((p) => p !== null && p.hue === null)) ||
    (colors.length > 1 &&
      knownHues.length === colors.length &&
      knownHues.every((a) => knownHues.every((b) => hueDistance(a, b) <= rules.harmony.analogousWithin)));

  if (colors.length === 0) {
    return { score: 0.7, accents, neutrals, monochrome: false, relation: 'none', reason: null };
  }

  const goodPair = findPair(colors, (a, b) => pairListed(rules.harmony.goodPairs, a, b, rules));

  let score: number;
  let relation: HarmonyRelation;
  let reason: string | null = null;

  if (accents.length === 0) {
    score = 0.9;
    relation = monochrome && colors.length === 1 ? 'tonal' : 'neutral';
    reason =
      colors.length > 1
        ? `${capitalize(listWords(neutrals.slice(0, 2)))} keep it to an easy neutral palette`
        : monochrome
          ? `All ${colors[0] ?? ''}: clean and tonal`
          : null;
  } else if (accents.length === 1) {
    score = 0.9;
    const accent = accents[0] ?? '';
    relation = monochrome && colors.length === 1 ? 'tonal' : 'single-accent';
    reason =
      monochrome && colors.length === 1
        ? `All ${accent}: a bold tonal look`
        : colors.length > 1
          ? `${capitalize(accent)} adds one pop of color to neutrals`
          : null;
  } else {
    const pairScores: number[] = [];
    let avoid = false;
    let unrelated = false;
    let best: { relation: HarmonyRelation; a: string; b: string } | null = null;
    for (let i = 0; i < accents.length; i += 1) {
      for (let j = i + 1; j < accents.length; j += 1) {
        const a = accents[i] ?? '';
        const b = accents[j] ?? '';
        const ha = findColorProfile(rules, a)?.hue ?? null;
        const hb = findColorProfile(rules, b)?.hue ?? null;
        if (pairListed(rules.harmony.avoidPairs, a, b, rules)) {
          pairScores.push(0.15);
          avoid = true;
        } else if (pairListed(rules.harmony.goodPairs, a, b, rules)) {
          pairScores.push(1);
          best = { relation: 'classic-pair', a, b };
        } else if (ha !== null && hb !== null && hueDistance(ha, hb) <= rules.harmony.analogousWithin) {
          pairScores.push(0.95);
          if (!best || best.relation === 'complementary') best = { relation: 'analogous', a, b };
        } else if (ha !== null && hb !== null && Math.abs(hueDistance(ha, hb) - 180) <= rules.harmony.complementaryTolerance) {
          pairScores.push(0.9);
          best ??= { relation: 'complementary', a, b };
        } else {
          pairScores.push(ha === null || hb === null ? 0.6 : 0.55);
          unrelated = true;
        }
      }
    }
    score = pairScores.reduce((sum, s) => sum + s, 0) / Math.max(1, pairScores.length);
    relation = avoid ? 'clashing' : unrelated ? 'mixed' : (best?.relation ?? 'mixed');
    if (!avoid && !unrelated && best) {
      const pair = `${capitalize(best.a)} and ${best.b}`;
      reason =
        best.relation === 'classic-pair'
          ? `${pair} are a classic pairing`
          : best.relation === 'analogous'
            ? `${pair} sit side by side on the color wheel`
            : `${pair} contrast as complementary colors`;
    }
  }

  // An explicitly good pair (possibly with a neutral, e.g. navy + burgundy) is the best reason.
  if (goodPair && relation !== 'clashing') {
    score = Math.max(score, 1);
    if (relation !== 'classic-pair') reason = `${capitalize(goodPair[0])} and ${goodPair[1]} are a classic pairing`;
    if (relation === 'neutral' || relation === 'single-accent' || relation === 'mixed') relation = 'classic-pair';
  }

  const excess = accents.length - maxAccent;
  if (excess > 0) {
    score -= 0.3 * excess;
    relation = 'busy';
    reason = null;
  }
  if (monochrome && colors.length > 1 && excess <= 0) {
    score = Math.max(score, 0.95);
    if (relation !== 'classic-pair') {
      relation = 'tonal';
      reason = `${capitalize(listWords(colors.slice(0, 3)))} keep it in one color family`;
    }
  }

  return { score: clamp01(score), accents, neutrals, monochrome, relation, reason };
}

function findPair(values: readonly string[], test: (a: string, b: string) => boolean): [string, string] | null {
  for (let i = 0; i < values.length; i += 1) {
    for (let j = i + 1; j < values.length; j += 1) {
      const a = values[i];
      const b = values[j];
      if (a !== undefined && b !== undefined && test(a, b)) return [a, b];
    }
  }
  return null;
}

// ---------------------------------------------------------------- Item facts ----

export interface ItemInfo {
  /** Stemmed words from name, tags, notes and styles ("|" separates fields so phrases don't span them). */
  words: string[];
  formality: Formality;
  /** Canonical color names. */
  colors: string[];
  /** True when the item has no colors or only neutral ones. */
  neutral: boolean;
}

const FIELD_BREAK = '|';

function fieldWords(fields: readonly string[]): string[] {
  return fields.flatMap((field) => [...tokenize(field).map(stem), FIELD_BREAK]);
}

function itemWords(item: ClothingItem): string[] {
  return fieldWords([item.name, ...item.tags, item.notes, ...item.styles]);
}

/** True when an item's name/tags/notes/styles contain the keyword (a word or phrase). */
export function itemMatches(words: readonly string[], keyword: string): boolean {
  return containsPhrase(words, stemPhrase(keyword));
}

/**
 * An item's formality. Precedence (most specific first):
 * 1. A keyword from `formality.byKeyword` in the item's name, tags or notes ("blazer", "hoodie") —
 *    a garment-type word describes this exact piece, whereas style tags are often broad.
 *    When several match, the longest keyword wins (a phrase is more specific); ties take the
 *    rounded average.
 * 2. The item's styles via `formality.byStyle` (rounded average when there are several).
 * 3. `formality.byCategory`, then `formality.default`.
 */
export function itemFormality(item: ClothingItem, rules: StyleRules): Formality {
  const textWords = fieldWords([item.name, ...item.tags, item.notes]);
  let bestLength = 0;
  let matched: Formality[] = [];
  for (const [keyword, level] of Object.entries(rules.formality.byKeyword)) {
    const phrase = stemPhrase(keyword);
    if (phrase.length === 0 || !containsPhrase(textWords, phrase)) continue;
    if (phrase.length > bestLength) {
      bestLength = phrase.length;
      matched = [level];
    } else if (phrase.length === bestLength) {
      matched.push(level);
    }
  }
  if (matched.length > 0) return roundedMean(matched);

  const byStyle = item.styles.flatMap((s) => {
    const level = rules.formality.byStyle[s.toLowerCase().trim()];
    return level === undefined ? [] : [level];
  });
  if (byStyle.length > 0) return roundedMean(byStyle);

  return rules.formality.byCategory[item.category] ?? rules.formality.default;
}

function roundedMean(levels: readonly Formality[]): Formality {
  return toFormality(levels.reduce<number>((sum, l) => sum + l, 0) / levels.length);
}

export function toFormality(value: number): Formality {
  const rounded = Math.min(3, Math.max(0, Math.round(value)));
  return rounded === 0 ? 0 : rounded === 1 ? 1 : rounded === 2 ? 2 : 3;
}

export const FORMALITY_LABELS: Record<Formality, string> = {
  0: 'relaxed',
  1: 'casual',
  2: 'smart-casual',
  3: 'formal',
};

/** Distance of a formality level outside a range (0 when inside). */
export function formalityDistance(level: Formality, range: FormalityRange): number {
  return Math.max(0, range.min - level, level - range.max);
}

/** Items with no seasons count as all-season. */
export function fitsSeasons(item: ClothingItem, seasons: readonly Season[]): boolean {
  return seasons.length === 0 || item.seasons.length === 0 || item.seasons.some((s) => seasons.includes(s));
}

export type Climate = 'cold' | 'normal' | 'warm';

/** cold: any requested season encourages layers; warm: every requested season is a light one. */
export function climateFor(seasons: readonly Season[], rules: StyleRules): Climate {
  if (seasons.length === 0) return 'normal';
  if (seasons.some((s) => rules.composition.layerSeasons.includes(s))) return 'cold';
  if (seasons.every((s) => rules.composition.lightSeasons.includes(s))) return 'warm';
  return 'normal';
}

// ---------------------------------------------------------------- Context ----

export function setKey(ids: readonly ItemId[]): string {
  return [...new Set(ids)].sort().join('\u0000');
}

const pairKey = (a: string, b: string): string => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/**
 * Learned signal for a pair of items. `up`/`down` are summed feedback weights (tried outfits
 * ×2, decayed by age); `saved` counts saved outfits containing both.
 */
interface PairSignal {
  up: number;
  down: number;
  saved: number;
}

/** A look the user rated 👎 overall (net of all its ratings), for near-duplicate penalties. */
interface DislikedSet {
  ids: ReadonlySet<ItemId>;
  /** Summed negative weight (positive number). */
  strength: number;
}

/**
 * What the stylist has learned from 👍/👎 beyond exact items. Each map holds a net signed
 * weight (sum of feedbackWeight over rated looks with that feature): positive = liked.
 */
export interface LearnedTaste {
  items: ReadonlyMap<ItemId, number>;
  /** Canonical colors and canonical color pairs ("navy", "navy|white"). */
  colors: ReadonlyMap<string, number>;
  /** Lowercased item style values ("smart", "casual"). */
  styles: ReadonlyMap<string, number>;
  /** Overall formality level of rated looks. */
  formality: ReadonlyMap<Formality, number>;
}

/** Precomputed context lookups, so scoring many candidates stays cheap. */
export interface PreparedScoring {
  info(item: ClothingItem): ItemInfo;
  pairSignal(a: ItemId, b: ItemId): PairSignal | undefined;
  /** Net rating of exactly this item set (by setKey), if it was rated. */
  exactFeedback(key: string): 'up' | 'down' | undefined;
  /** Strongest 👎 look overlapping this set by ≥ NEAR_DISLIKE_OVERLAP (0 when none). */
  dislikedOverlap(ids: readonly ItemId[]): number;
  taste: LearnedTaste;
  /** Whether any feedback or saved outfits exist (the feedback component applies). */
  hasSignals: boolean;
  recentKeys: ReadonlySet<string>;
  recentSets: readonly ReadonlySet<ItemId>[];
  ownedCategories: ReadonlySet<Category>;
  /** The user's "My style" profile, canonicalised; null when they have none. */
  profile: PreparedProfile | null;
}

/** "My style" in scoring form. Colors are canonical; avoided colors never count as liked. */
export interface PreparedProfile {
  favorites: ReadonlySet<string>;
  avoid: ReadonlySet<string>;
  /** Inspiration palette share per canonical color (avoided colors removed). */
  palette: ReadonlyMap<string, number>;
  /** Survey aesthetics plus the style album's (de-duplicated, survey first). */
  styleWords: readonly StyleWordRule[];
  /** The survey's usual formality, else the style album's. */
  formalityLean: Formality | null;
  /** Colors from the last style-album analysis (canonical; avoided and survey favorites removed). */
  albumColors: ReadonlySet<string>;
  /** Garment / silhouette / fabric keywords from the last style-album analysis (lowercase). */
  albumKeywords: readonly string[];
  /** An album color's pull relative to a favorite (rules.styleAlbum.colorStrength). */
  albumColorStrength: number;
  /** rules.styleAlbum.keywordFullShare. */
  albumKeywordFullShare: number;
}

/** Album keywords an item matches (a phrase, or failing that its last word, e.g. "brown loafers" → "loafers"). */
export function albumKeywordsMatched(words: readonly string[], keywords: readonly string[]): string[] {
  return keywords.filter((keyword) => {
    if (itemMatches(words, keyword)) return true;
    const tokens = tokenize(keyword);
    const last = tokens[tokens.length - 1];
    return tokens.length > 1 && last !== undefined && last.length > 2 && itemMatches(words, last);
  });
}

/** Canonicalises the profile against the rules; null when it says nothing. */
export function prepareProfile(input: StylistProfile | null | undefined, rules: StyleRules): PreparedProfile | null {
  if (!input) return null;
  const profile = input.profile;
  const avoid = new Set((profile?.avoidColors ?? []).map((c) => canonicalColor(rules, c)).filter((c) => c));
  const favorites = new Set(
    (profile?.favoriteColors ?? []).map((c) => canonicalColor(rules, c)).filter((c) => c && !avoid.has(c)),
  );
  const palette = new Map<string, number>();
  for (const color of input.palette) {
    const name = canonicalColor(rules, color.name);
    if (!name || avoid.has(name) || !(color.share > 0)) continue;
    palette.set(name, (palette.get(name) ?? 0) + color.share);
  }
  const ai = input.ai;
  const styleWordIds = [...new Set([...(profile?.styleWords ?? []), ...(ai?.styleWords ?? [])])];
  const styleWords = styleWordIds.flatMap((id) => {
    const rule = rules.styleWords.find((s) => s.id === id);
    return rule ? [rule] : [];
  });
  const formalityLean = profile?.formalityLean ?? ai?.formalityLean ?? null;
  const albumColors = new Set(
    (ai?.colors ?? []).map((c) => canonicalColor(rules, c)).filter((c) => c && !avoid.has(c) && !favorites.has(c)),
  );
  const albumKeywords = [
    ...new Set((ai?.keywords ?? []).map((k) => k.toLowerCase().trim()).filter((k) => tokenize(k).length > 0)),
  ];
  if (
    favorites.size === 0 &&
    avoid.size === 0 &&
    palette.size === 0 &&
    styleWords.length === 0 &&
    formalityLean === null &&
    albumColors.size === 0 &&
    albumKeywords.length === 0
  ) {
    return null;
  }
  return {
    favorites,
    avoid,
    palette,
    styleWords,
    formalityLean,
    albumColors,
    albumKeywords,
    albumColorStrength: rules.styleAlbum.colorStrength,
    albumKeywordFullShare: rules.styleAlbum.keywordFullShare,
  };
}

/** How much the profile likes a (non-avoided) canonical color, 0–1. */
export function profileColorAffinity(profile: PreparedProfile, color: string): number {
  if (profile.avoid.has(color)) return 0;
  if (profile.favorites.has(color)) return 1;
  const fromPalette = Math.min(1, (profile.palette.get(color) ?? 0) / PALETTE_FULL_SHARE);
  const fromAlbum = profile.albumColors.has(color) ? profile.albumColorStrength : 0;
  return Math.max(fromPalette, fromAlbum);
}

export interface PrepareOptions {
  /** Current time in ms (for feedback decay). Defaults to Date.now(). */
  now?: number;
}

/** Item sets overlapping a 👎 look at least this much (Jaccard) count as "the same look". */
export const NEAR_DISLIKE_OVERLAP = 0.75;

/** Canonical color features of a look: each color and each color pair. */
function colorFeatures(colors: readonly string[]): string[] {
  const unique = [...new Set(colors)].sort();
  const features = [...unique];
  for (let i = 0; i < unique.length; i += 1) {
    for (let j = i + 1; j < unique.length; j += 1) features.push(`${unique[i] ?? ''}|${unique[j] ?? ''}`);
  }
  return features;
}

function lookFormality(infos: readonly { formality: Formality; category: Category }[]): Formality | null {
  const levels = infos.filter((i) => i.category !== 'accessories').map((i) => i.formality);
  return levels.length === 0 ? null : toFormality(levels.reduce<number>((sum, l) => sum + l, 0) / levels.length);
}

function lookStyles(items: readonly ClothingItem[]): string[] {
  return [...new Set(items.flatMap((i) => i.styles.map((s) => s.toLowerCase().trim()).filter((s) => s)))];
}

export function prepareScoring(context: StylistContext, rules: StyleRules, options: PrepareOptions = {}): PreparedScoring {
  const now = options.now ?? Date.now();
  const infoCache = new Map<ClothingItem, ItemInfo>();
  const info = (item: ClothingItem): ItemInfo => {
    let cached = infoCache.get(item);
    if (!cached) {
      const colors = [...new Set(item.colors.map((c) => canonicalColor(rules, c)))];
      cached = {
        words: itemWords(item),
        formality: itemFormality(item, rules),
        colors,
        neutral: colors.every((c) => isNeutralColor(rules, c)),
      };
      infoCache.set(item, cached);
    }
    return cached;
  };
  const byId = new Map(context.wardrobe.map((item) => [item.id, item]));

  const pairs = new Map<string, PairSignal>();
  const bump = (ids: readonly ItemId[], field: keyof PairSignal, amount: number) => {
    const unique = [...new Set(ids)];
    for (let i = 0; i < unique.length; i += 1) {
      for (let j = i + 1; j < unique.length; j += 1) {
        const a = unique[i];
        const b = unique[j];
        if (a === undefined || b === undefined) continue;
        const key = pairKey(a, b);
        const signal = pairs.get(key) ?? { up: 0, down: 0, saved: 0 };
        signal[field] += amount;
        pairs.set(key, signal);
      }
    }
  };
  const add = <K>(map: Map<K, number>, key: K, amount: number) => map.set(key, (map.get(key) ?? 0) + amount);

  const exactNet = new Map<string, number>();
  const exactIds = new Map<string, ItemId[]>();
  const itemTaste = new Map<ItemId, number>();
  const colorTaste = new Map<string, number>();
  const styleTaste = new Map<string, number>();
  const formalityTaste = new Map<Formality, number>();
  for (const fb of context.feedback) {
    const weight = feedbackWeight(fb, now);
    bump(fb.itemIds, weight > 0 ? 'up' : 'down', Math.abs(weight));
    const key = setKey(fb.itemIds);
    add(exactNet, key, weight);
    exactIds.set(key, [...new Set(fb.itemIds)]);

    // Generalise from the items still in the wardrobe.
    const items = fb.itemIds.flatMap((id) => {
      const item = byId.get(id);
      return item ? [item] : [];
    });
    if (items.length === 0) continue;
    for (const item of items) add(itemTaste, item.id, weight);
    for (const feature of colorFeatures(items.flatMap((i) => info(i).colors))) add(colorTaste, feature, weight);
    for (const style of lookStyles(items)) add(styleTaste, style, weight);
    const level = lookFormality(items.map((i) => ({ formality: info(i).formality, category: i.category })));
    if (level !== null) add(formalityTaste, level, weight);
  }
  for (const outfit of context.savedOutfits) bump(outfit.itemIds, 'saved', 1);

  const exact = new Map<string, 'up' | 'down'>();
  const disliked: DislikedSet[] = [];
  for (const [key, net] of exactNet) {
    if (net > 0) exact.set(key, 'up');
    if (net < 0) {
      exact.set(key, 'down');
      disliked.push({ ids: new Set(exactIds.get(key) ?? []), strength: -net });
    }
  }

  return {
    info,
    pairSignal: (a, b) => pairs.get(pairKey(a, b)),
    exactFeedback: (key) => exact.get(key),
    dislikedOverlap(ids) {
      if (disliked.length === 0) return 0;
      const set = new Set(ids);
      let best = 0;
      for (const look of disliked) {
        const overlap = setOverlap(set, look.ids);
        if (overlap >= NEAR_DISLIKE_OVERLAP) best = Math.max(best, overlap);
      }
      return best;
    },
    taste: { items: itemTaste, colors: colorTaste, styles: styleTaste, formality: formalityTaste },
    hasSignals: context.feedback.length > 0 || context.savedOutfits.length > 0,
    recentKeys: new Set(context.recent.map(setKey)),
    recentSets: context.recent.map((ids) => new Set(ids)),
    ownedCategories: new Set(context.wardrobe.map((i) => i.category)),
    profile: prepareProfile(context.profile, rules),
  };
}

// ---------------------------------------------------------------- Rule lookups ----

export function occasionFor(rules: StyleRules, constraints: StyleConstraints): OccasionRule | null {
  return constraints.occasionId ? (rules.occasions.find((o) => o.id === constraints.occasionId) ?? null) : null;
}

export function styleWordsFor(rules: StyleRules, constraints: StyleConstraints): StyleWordRule[] {
  return constraints.styleWordIds.flatMap((id) => {
    const rule = rules.styleWords.find((s) => s.id === id);
    return rule ? [rule] : [];
  });
}

/** Max accent colors: the strictest style-word override, else the rules' default. */
export function maxAccentFor(rules: StyleRules, constraints: StyleConstraints): number {
  const overrides = styleWordsFor(rules, constraints).flatMap((s) => (s.maxAccentColors === null ? [] : [s.maxAccentColors]));
  return overrides.length > 0 ? Math.min(...overrides) : rules.harmony.maxAccentColors;
}

/** 1 for an item matching a prefer keyword, 0 for an avoid keyword, 0.6 otherwise. */
export function keywordFit(words: readonly string[], prefer: readonly string[], avoid: readonly string[]): number {
  if (avoid.some((k) => itemMatches(words, k))) return 0;
  if (prefer.some((k) => itemMatches(words, k))) return 1;
  return 0.6;
}

// ---------------------------------------------------------------- Belt ↔ shoes ----

export interface LeatherMatch {
  match: boolean;
  reason: string | null;
}

/** Whether the belt and shoes fall in the same leather color group (null when not both present/known). */
export function leatherMatch(items: readonly ClothingItem[], rules: StyleRules, prepared: PreparedScoring): LeatherMatch | null {
  const belt = items.find((i) => i.category === 'belts');
  const shoes = items.find((i) => i.category === 'shoes');
  if (!belt || !shoes) return null;
  const beltGroup = leatherGroup(belt, rules, prepared);
  const shoeGroup = leatherGroup(shoes, rules, prepared);
  if (!beltGroup || !shoeGroup) return null;
  if (beltGroup.index !== shoeGroup.index) return { match: false, reason: null };
  return { match: true, reason: `${capitalize(beltGroup.word)} belt matches ${shoeGroup.word} shoes` };
}

function leatherGroup(item: ClothingItem, rules: StyleRules, prepared: PreparedScoring): { index: number; word: string } | null {
  const info = prepared.info(item);
  for (const [index, group] of rules.composition.matchingLeatherGroups.entries()) {
    for (const keyword of group) {
      const color = canonicalColor(rules, keyword);
      if (info.colors.includes(color)) return { index, word: color };
      if (itemMatches(info.words, keyword)) return { index, word: keyword.toLowerCase() };
    }
  }
  return null;
}

// ---------------------------------------------------------------- Outfit score ----

export interface ScoreResult {
  /** 0–1, higher is better. */
  score: number;
  /** At most three short, human reasons. */
  reasons: string[];
}

export interface ScoreBreakdown extends ScoreResult {
  /** Component scores (0–1) that applied; components that don't apply are absent. */
  components: Partial<Record<keyof StyleRules['weights'], number>>;
}

interface Reason {
  text: string;
  strength: number;
}

const MAX_REASONS = 3;

export function scoreOutfit(
  items: readonly ClothingItem[],
  constraints: StyleConstraints,
  rules: StyleRules,
  context: StylistContext,
  prepared: PreparedScoring = prepareScoring(context, rules),
): ScoreBreakdown {
  const reasons: Reason[] = [];
  const components: ScoreBreakdown['components'] = {};
  const infos = items.map((item) => prepared.info(item));
  const occasion = occasionFor(rules, constraints);
  const styleWords = styleWordsFor(rules, constraints);

  // Color harmony (+ belt/shoe leather match).
  const harmony = colorHarmony(items, rules, maxAccentFor(rules, constraints));
  let color = harmony.score;
  if (harmony.reason && harmony.score >= 0.85) reasons.push({ text: harmony.reason, strength: 0.8 });
  const leather = leatherMatch(items, rules, prepared);
  if (leather) {
    color = clamp01(color + (leather.match ? 0.1 : -0.15));
    if (leather.reason) reasons.push({ text: leather.reason, strength: 0.7 });
  }
  components.colorHarmony = color;

  // Formality: distance outside the requested range, or coherence when no range was asked for.
  const levels = items.filter((i) => i.category !== 'accessories').map((i) => prepared.info(i).formality);
  if (levels.length > 0) {
    const range = constraints.formality;
    if (range) {
      const fits = levels.map((l) => {
        const d = formalityDistance(l, range);
        return d === 0 ? 1 : d === 1 ? 0.45 : 0;
      });
      components.formalityFit = mean(fits);
      if (components.formalityFit >= 0.9) {
        const label = capitalize(FORMALITY_LABELS[toFormality(mean(levels))]);
        reasons.push(
          occasion
            ? { text: `${label} pieces suit ${occasion.label.toLowerCase()}`, strength: 0.9 }
            : { text: `Everything sits at a ${label.toLowerCase()} level, as asked`, strength: 0.5 },
        );
      }
    } else {
      const spread = Math.max(...levels) - Math.min(...levels);
      components.formalityFit = spread <= 1 ? 1 : spread === 2 ? 0.6 : 0.3;
    }
  }

  // Season fit: share of pieces suited to the season, plus layering for the climate.
  if (constraints.seasons.length > 0) {
    const share = mean(items.map((i) => (fitsSeasons(i, constraints.seasons) ? 1 : 0)));
    const climate = climateFor(constraints.seasons, rules);
    const slots = items.map(slotForItem);
    const layered = slots.includes('outer') || slots.includes('mid');
    const layering = climate === 'cold' ? (layered ? 1 : 0.3) : climate === 'warm' ? (slots.includes('outer') ? 0.2 : 1) : 1;
    components.seasonFit = 0.75 * share + 0.25 * layering;
    if (components.seasonFit >= 0.85) {
      const seasonText = listWords(constraints.seasons);
      const text =
        climate === 'cold' && layered
          ? `Layered up for ${seasonText}`
          : climate === 'warm'
            ? `Light pieces for ${seasonText}`
            : `Every piece works in ${seasonText}`;
      reasons.push({ text, strength: 0.6 });
    }
  }

  // Style words (minimalist, monochrome…) and requested colors.
  const styleParts: number[] = [];
  for (const rule of styleWords) {
    const part = styleWordFit(rule, infos, harmony, items.length);
    styleParts.push(part);
    if (part >= 0.8) {
      const label = rule.label.toLowerCase();
      const text = rule.monochrome
        ? `One color family for a ${label} look`
        : rule.maxPieces !== null
          ? `Kept to ${items.length} pieces for a ${label} look`
          : rule.preferNeutrals
            ? `Neutral pieces keep it ${label}`
            : `${capitalize(label)} pieces, as asked`;
      reasons.push({ text, strength: 0.85 });
    }
  }
  if (constraints.includeColors.length > 0) {
    const present = new Set(infos.flatMap((info) => info.colors));
    const found = constraints.includeColors.filter((c) => present.has(c));
    styleParts.push(0.3 + (0.7 * found.length) / constraints.includeColors.length);
    if (found.length > 0) reasons.push({ text: `Includes the ${listWords(found)} you asked for`, strength: 0.95 });
  }
  if (styleParts.length > 0) components.styleMatch = mean(styleParts);

  // Occasion keywords and required categories.
  if (occasion) {
    let fit = mean(infos.map((info) => keywordFit(info.words, occasion.preferKeywords, occasion.avoidKeywords)));
    for (const category of occasion.requireCategories) {
      if (prepared.ownedCategories.has(category) && !items.some((i) => i.category === category)) fit *= 0.6;
    }
    components.occasionKeywords = fit;
    const star = items.find((item) => occasion.preferKeywords.some((k) => itemMatches(prepared.info(item).words, k)));
    if (star && fit >= 0.7) reasons.push({ text: `Right for ${occasion.label.toLowerCase()}: ${star.name || 'this piece'}`, strength: 0.55 });
  }

  // "My style" profile: favorite / inspiration colors, avoided colors, aesthetics and usual formality.
  // Explicit prompt words win: a color the prompt asks for is never penalised as avoided, prompt style
  // words replace the profile's, and a prompt formality or occasion replaces the formality lean.
  let profileFactor = 1;
  const profile = prepared.profile;
  if (profile) {
    const parts: number[] = [];
    const lookColors = [...new Set(infos.flatMap((info) => info.colors))];
    const asked = new Set(constraints.includeColors);
    const avoided = lookColors.filter((c) => profile.avoid.has(c) && !asked.has(c));
    const liked = lookColors.filter(
      (c) => !avoided.includes(c) && (profile.favorites.has(c) || (profile.palette.get(c) ?? 0) >= PALETTE_REASON_SHARE),
    );
    const albumLiked = lookColors.filter((c) => !avoided.includes(c) && !liked.includes(c) && profile.albumColors.has(c));
    const hasColorTaste =
      profile.favorites.size > 0 || profile.avoid.size > 0 || profile.palette.size > 0 || profile.albumColors.size > 0;
    if (hasColorTaste && lookColors.length > 0) {
      if (avoided.length > 0) {
        parts.push(0);
        profileFactor = AVOIDED_COLOR_FACTOR;
      } else {
        const affinity = mean(lookColors.map((c) => profileColorAffinity(profile, c)));
        parts.push(0.4 + 0.6 * affinity);
      }
    }
    let bestStyle: { rule: StyleWordRule; fit: number } | null = null;
    if (styleWords.length === 0) {
      for (const rule of profile.styleWords) {
        const fit = styleWordFit(rule, infos, harmony, items.length, false);
        if (!bestStyle || fit > bestStyle.fit) bestStyle = { rule, fit };
      }
      if (bestStyle) parts.push(bestStyle.fit);
    }
    // Style-album keywords (wide-leg, linen, loafers…): share of pieces that match one.
    const albumMatched: string[] = [];
    if (profile.albumKeywords.length > 0) {
      let matchingPieces = 0;
      for (const info of infos) {
        const matched = albumKeywordsMatched(info.words, profile.albumKeywords);
        if (matched.length > 0) matchingPieces += 1;
        for (const keyword of matched) if (!albumMatched.includes(keyword)) albumMatched.push(keyword);
      }
      const share = infos.length > 0 ? matchingPieces / infos.length : 0;
      parts.push(0.3 + 0.7 * Math.min(1, share / profile.albumKeywordFullShare));
    }
    if (profile.formalityLean !== null && !constraints.formality && !occasion) {
      const level = lookFormality(items.map((item, i) => ({ formality: infos[i]?.formality ?? 1, category: item.category })));
      if (level !== null) parts.push(LEAN_FIT[Math.abs(level - profile.formalityLean)] ?? 0);
    }
    if (parts.length > 0) components.profile = mean(parts);
    // At most one profile reason.
    if (avoided.length === 0) {
      if (albumMatched.length > 0) {
        reasons.push({ text: `Matches your style album: ${listWords(albumMatched.slice(0, 2))}`, strength: 0.72 });
      } else if (liked.length > 0) {
        reasons.push({ text: `Matches your style: ${listWords(liked.slice(0, 2))}`, strength: 0.72 });
      } else if (albumLiked.length > 0) {
        reasons.push({ text: `Matches your style album: ${listWords(albumLiked.slice(0, 2))}`, strength: 0.7 });
      } else if (bestStyle && bestStyle.fit >= 0.8) {
        reasons.push({ text: `Fits your ${bestStyle.rule.label.toLowerCase()} style`, strength: 0.68 });
      }
    }
  }

  // Feedback: 👍/👎 on Style me suggestions and on tried outfits, plus pairs saved together.
  //
  // How feedback shapes suggestions (all weights precomputed in prepareScoring):
  // - Every rating is weighted by feedbackWeight: tried outfits count ×2 (the user wore them),
  //   and influence halves every ~90 days so tastes can change.
  // - Exact item pairs: pairs from liked looks rise, pairs from disliked looks fall.
  // - Learned taste generalises to looks never rated: items, colors / color pairs, style values
  //   and overall formality from liked looks boost similar candidates; disliked ones penalise.
  // - The exact rated set gets a bonus (👍) or a big penalty (👎); a candidate that is the same
  //   as, or overlaps ≥ 75% with, a 👎 look is also scaled down overall (see dislikeFactor).
  //   A 👍 look may come back, but novelty still discourages repeating it.
  let dislikeFactor = 1;
  if (prepared.hasSignals) {
    const ids = items.map((i) => i.id);
    let raw = 0;
    let pairCount = 0;
    let liked = 0;
    let saved = 0;
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        if (!a || !b) continue;
        pairCount += 1;
        const signal = prepared.pairSignal(a.id, b.id);
        if (!signal) continue;
        const net = signal.up - signal.down;
        raw += Math.max(-1, Math.min(1, net)) + (signal.saved > 0 ? 0.5 : 0);
        if (net > 0) liked += 1;
        if (signal.saved > 0) saved += 1;
      }
    }
    raw /= Math.max(1, pairCount);

    const taste = prepared.taste;
    const tasteOf = <K>(map: ReadonlyMap<K, number>, keys: readonly K[]) =>
      keys.length === 0 ? 0 : mean(keys.map((k) => squashTaste(map.get(k) ?? 0)));
    const itemTaste = tasteOf(taste.items, ids);
    const colorTaste = tasteOf(taste.colors, colorFeatures(infos.flatMap((info) => info.colors)));
    const styleTaste = tasteOf(taste.styles, lookStyles(items));
    const level = lookFormality(items.map((item, i) => ({ formality: infos[i]?.formality ?? 1, category: item.category })));
    const formalityTaste = level === null ? 0 : tasteOf(taste.formality, [level]);
    const similar = TASTE_MIX.items * itemTaste + TASTE_MIX.styles * styleTaste + TASTE_MIX.formality * formalityTaste;
    raw += similar + TASTE_MIX.colors * colorTaste;

    const exact = prepared.exactFeedback(setKey(ids));
    if (exact === 'up') raw += 1;
    if (exact === 'down') raw -= 2;
    const overlap = prepared.dislikedOverlap(ids);
    if (overlap > 0) dislikeFactor = 1 - 0.6 * overlap;
    components.feedback = clamp01(0.5 + raw / 2.5);

    if (overlap === 0) {
      if (exact === 'up' || liked > 0) reasons.push({ text: 'Builds on looks you liked', strength: 0.75 });
      else if (colorTaste >= 0.25) reasons.push({ text: "Uses colors you've rated highly", strength: 0.7 });
      else if (similar >= 0.15) reasons.push({ text: 'Similar to looks you liked', strength: 0.7 });
      else if (saved > 0) reasons.push({ text: "Pairs pieces you've saved together before", strength: 0.65 });
    }
  }

  // Novelty: avoid repeating recent suggestions.
  if (prepared.recentSets.length > 0) {
    const ids = items.map((i) => i.id);
    if (prepared.recentKeys.has(setKey(ids))) {
      components.novelty = 0;
    } else {
      const overlap = Math.max(
        ...prepared.recentSets.map((recent) => {
          const shared = ids.filter((id) => recent.has(id)).length;
          return shared / Math.max(1, new Set([...ids, ...recent]).size);
        }),
      );
      components.novelty = 1 - 0.6 * overlap;
    }
  }

  return {
    score: weightedScore(components, rules.weights) * dislikeFactor * profileFactor,
    reasons: topReasons(reasons),
    components,
  };
}

/** How well a look fits one style word (0–1). `withPieceCap` = false ignores the rule's piece cap. */
function styleWordFit(
  rule: StyleWordRule,
  infos: readonly ItemInfo[],
  harmony: ColorHarmony,
  pieceCount: number,
  withPieceCap = true,
): number {
  const parts: number[] = [];
  if (rule.preferKeywords.length > 0 || rule.avoidKeywords.length > 0) {
    parts.push(mean(infos.map((info) => keywordFit(info.words, rule.preferKeywords, rule.avoidKeywords))));
  }
  if (rule.preferNeutrals) parts.push(mean(infos.map((info) => (info.neutral ? 1 : 0))));
  if (rule.monochrome) parts.push(harmony.monochrome ? 1 : 0.3);
  if (withPieceCap && rule.maxPieces !== null) parts.push(pieceCount <= rule.maxPieces ? 1 : 0.4);
  return parts.length > 0 ? mean(parts) : 1;
}

/** A whole look is scaled by this when it wears a color the user avoids (and the prompt didn't ask for it). */
export const AVOIDED_COLOR_FACTOR = 0.7;
/** An inspiration-palette share at which a color counts as fully "yours". */
const PALETTE_FULL_SHARE = 0.25;
/** Minimum inspiration-palette share for a color to be named in "Matches your style". */
const PALETTE_REASON_SHARE = 0.1;
/** Profile formality fit by distance from the user's usual formality. */
const LEAN_FIT = [1, 0.6, 0.2, 0] as const;

/** Share of the learned-taste signal per feature (sums to 1). */
const TASTE_MIX = { items: 0.3, colors: 0.3, styles: 0.2, formality: 0.2 } as const;

/**
 * Maps a net learned weight to -1…1. One fresh tried-outfit rating (2) ≈ 0.76, one suggestion
 * rating (1) ≈ 0.46, so a few consistent ratings saturate instead of growing without bound.
 */
function squashTaste(value: number): number {
  return Math.tanh(value / 2);
}

function weightedScore(components: ScoreBreakdown['components'], weights: StyleRules['weights']): number {
  let total = 0;
  let weightSum = 0;
  const applied: number[] = [];
  for (const [key, value] of Object.entries(components) as [keyof StyleRules['weights'], number | undefined][]) {
    if (value === undefined) continue;
    applied.push(value);
    const weight = Math.max(0, weights[key]);
    total += weight * value;
    weightSum += weight;
  }
  if (weightSum > 0) return clamp01(total / weightSum);
  return applied.length > 0 ? clamp01(mean(applied)) : 0;
}

function topReasons(reasons: readonly Reason[]): string[] {
  const seen = new Set<string>();
  return [...reasons]
    .sort((a, b) => b.strength - a.strength)
    .filter((r) => (seen.has(r.text) ? false : (seen.add(r.text), true)))
    .slice(0, MAX_REASONS)
    .map((r) => r.text);
}

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
