import type { ClothingItem } from '../src/core/models/clothing';
import type { StyleConstraints, StyleRules, StylistContext, StylistRequest } from '../src/core/stylist/types';
import { makeItem } from './fixtures';

/** Small, self-contained rule set for engine tests (independent of the real style-rules.json). */
export function fixtureRules(): StyleRules {
  return {
    version: 1,
    updated: '2026-12-24',
    colors: [
      { name: 'black', aliases: [], neutral: true, hue: null, lightness: 'dark', temperature: 'neutral' },
      { name: 'white', aliases: ['ivory'], neutral: true, hue: null, lightness: 'light', temperature: 'neutral' },
      { name: 'grey', aliases: ['gray', 'charcoal'], neutral: true, hue: null, lightness: 'mid', temperature: 'neutral' },
      { name: 'navy', aliases: [], neutral: true, hue: 225, lightness: 'dark', temperature: 'cool' },
      { name: 'cream', aliases: [], neutral: true, hue: 45, lightness: 'light', temperature: 'warm' },
      { name: 'brown', aliases: ['chocolate', 'tan'], neutral: true, hue: 30, lightness: 'dark', temperature: 'warm' },
      { name: 'blue', aliases: [], neutral: false, hue: 215, lightness: 'mid', temperature: 'cool' },
      { name: 'light blue', aliases: ['sky blue'], neutral: false, hue: 205, lightness: 'light', temperature: 'cool' },
      { name: 'red', aliases: [], neutral: false, hue: 0, lightness: 'mid', temperature: 'warm' },
      { name: 'green', aliases: [], neutral: false, hue: 130, lightness: 'mid', temperature: 'cool' },
      { name: 'orange', aliases: [], neutral: false, hue: 28, lightness: 'mid', temperature: 'warm' },
      { name: 'purple', aliases: [], neutral: false, hue: 280, lightness: 'mid', temperature: 'cool' },
      { name: 'yellow', aliases: [], neutral: false, hue: 55, lightness: 'light', temperature: 'warm' },
      { name: 'burgundy', aliases: ['oxblood'], neutral: false, hue: 345, lightness: 'dark', temperature: 'warm' },
    ],
    harmony: {
      maxAccentColors: 2,
      analogousWithin: 40,
      complementaryTolerance: 25,
      goodPairs: [['navy', 'burgundy']],
      avoidPairs: [['red', 'green']],
    },
    formality: {
      byStyle: { lounge: 0, sport: 0, casual: 1, outdoor: 1, smart: 2, formal: 3 },
      byKeyword: { hoodie: 0, sweatpants: 0, blazer: 2, suit: 3, 'dress shirt': 2, loafers: 2, sneakers: 1, oxford: 2 },
      byCategory: { tops: 1, bottoms: 1, shoes: 1, outerwear: 1 },
      default: 1,
    },
    occasions: [
      {
        id: 'dinner',
        label: 'Dinner',
        keywords: ['dinner', 'date night', 'restaurant'],
        formality: { min: 2, max: 3 },
        preferKeywords: ['smart', 'blazer', 'loafers'],
        avoidKeywords: ['hoodie', 'sport'],
        seasons: [],
        requireCategories: ['shoes'],
        tip: 'Dinner tip: one sharp piece lifts the whole look.',
      },
      {
        id: 'hike',
        label: 'Hike',
        keywords: ['hike', 'hiking', 'trail'],
        formality: { min: 0, max: 1 },
        preferKeywords: ['outdoor', 'boots'],
        avoidKeywords: ['loafers', 'blazer'],
        seasons: [],
        requireCategories: ['shoes'],
        tip: 'Hike tip: dress in layers.',
      },
      {
        id: 'beach',
        label: 'Beach',
        keywords: ['beach', 'beach day', 'pool'],
        formality: { min: 0, max: 1 },
        preferKeywords: ['shorts', 'linen'],
        avoidKeywords: ['wool'],
        seasons: ['summer'],
        requireCategories: [],
        tip: 'Beach tip: keep it light.',
      },
    ],
    styleWords: [
      {
        id: 'minimalist',
        label: 'Minimalist',
        keywords: ['minimalist', 'minimal', 'clean'],
        maxPieces: 4,
        preferNeutrals: true,
        maxAccentColors: 1,
        monochrome: false,
        preferKeywords: [],
        avoidKeywords: ['graphic'],
        formality: null,
        tip: 'Minimalist tip: fewer pieces, quiet colors.',
      },
      {
        id: 'monochrome',
        label: 'Monochrome',
        keywords: ['monochrome', 'tonal'],
        maxPieces: null,
        preferNeutrals: false,
        maxAccentColors: 1,
        monochrome: true,
        preferKeywords: [],
        avoidKeywords: [],
        formality: null,
        tip: 'Monochrome tip: vary textures.',
      },
    ],
    seasonKeywords: {
      spring: ['spring'],
      summer: ['summer', 'hot', 'warm'],
      autumn: ['autumn', 'fall'],
      winter: ['winter', 'cold', 'snow', 'freezing'],
    },
    categoryKeywords: {
      bottoms: ['pants', 'jeans', 'trousers', 'shorts'],
      outerwear: ['jacket', 'coat'],
      shoes: ['shoes', 'sneakers', 'boots'],
      tops: ['shirt', 'tee', 'top'],
    },
    composition: {
      maxPieces: 7,
      matchingLeatherGroups: [
        ['brown', 'tan', 'chocolate'],
        ['black'],
      ],
      layerSeasons: ['autumn', 'winter'],
      lightSeasons: ['summer'],
    },
    weights: { colorHarmony: 3, formalityFit: 3, seasonFit: 2, styleMatch: 2, occasionKeywords: 2, feedback: 1, novelty: 1, profile: 1.5 },
    styleAlbum: { colorStrength: 0.7, keywordFullShare: 0.5, keywordPickFactor: 1.6 },
    sources: [],
  };
}

/** A ~12 item wardrobe covering every slot. */
export function fixtureWardrobe() {
  const items = {
    tee: makeItem({ name: 'White tee', category: 'tops', colors: ['white'], styles: ['casual'] }),
    oxford: makeItem({ name: 'Oxford shirt', category: 'tops', colors: ['light blue'], styles: ['smart'] }),
    hoodie: makeItem({ name: 'Grey hoodie', category: 'tops', layer: 'mid', colors: ['grey'], styles: ['lounge'] }),
    sweater: makeItem({ name: 'Navy sweater', category: 'tops', layer: 'mid', colors: ['navy'], seasons: ['autumn', 'winter'] }),
    jeans: makeItem({ name: 'Blue jeans', category: 'bottoms', colors: ['blue'], styles: ['casual'] }),
    trousers: makeItem({ name: 'Charcoal trousers', category: 'bottoms', colors: ['charcoal'], styles: ['smart'] }),
    shorts: makeItem({ name: 'Linen shorts', category: 'bottoms', colors: ['cream'], seasons: ['summer'], styles: ['casual'] }),
    coat: makeItem({ name: 'Wool coat', category: 'outerwear', colors: ['black'], seasons: ['autumn', 'winter'], styles: ['smart'] }),
    sneakers: makeItem({ name: 'White sneakers', category: 'shoes', colors: ['white'], styles: ['casual'] }),
    loafers: makeItem({ name: 'Brown loafers', category: 'shoes', colors: ['brown'], styles: ['smart'] }),
    boots: makeItem({ name: 'Hiking boots', category: 'shoes', colors: ['brown'], styles: ['outdoor'], seasons: ['autumn', 'winter'] }),
    belt: makeItem({ name: 'Tan belt', category: 'belts', colors: ['tan'] }),
    cap: makeItem({ name: 'Black cap', category: 'hats', colors: ['black'], styles: ['casual'] }),
  };
  return { items, list: Object.values(items) as ClothingItem[] };
}

export function makeContext(wardrobe: readonly ClothingItem[], overrides: Partial<StylistContext> = {}): StylistContext {
  return { wardrobe, savedOutfits: [], feedback: [], recent: [], ...overrides };
}

export function makeRequest(prompt: string, overrides: Partial<StylistRequest> = {}): StylistRequest {
  return { prompt, anchorItemIds: [], excludeItemIds: [], lockedItemIds: [], count: 3, ...overrides };
}

export function constraintsOf(overrides: Partial<StyleConstraints> = {}): StyleConstraints {
  return {
    occasionId: null,
    formality: null,
    seasons: [],
    styleWordIds: [],
    includeColors: [],
    avoidColors: [],
    anchorCategories: [],
    excludeCategories: [],
    maxPieces: null,
    unmatched: [],
    ...overrides,
  };
}

/** Small deterministic PRNG (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
