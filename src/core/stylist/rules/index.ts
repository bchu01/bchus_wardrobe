/**
 * The smart stylist's updatable rule set.
 *
 * style-rules.json holds the styling knowledge (colors, dress codes, occasions, aesthetics…).
 * Everything that loads rules goes through parseStyleRules, a strict validator, so an edited or
 * imported rules file is rejected with a clear, path-like message instead of breaking the engine.
 */
import { CATEGORIES, SEASONS, type Category, type Season } from '../../models/clothing';
import type {
  ColorHarmonyRules,
  ColorProfile,
  CompositionRules,
  Formality,
  FormalityRange,
  FormalityRules,
  OccasionRule,
  ScoreWeights,
  StyleRules,
  StyleAlbumRules,
  StyleSource,
  StyleWordRule,
} from '../types';
import rawRules from './style-rules.json';

export class InvalidStyleRulesError extends Error {
  readonly path: string;

  constructor(path: string, problem: string) {
    super(`Invalid style rules at ${path}: ${problem}`);
    this.name = 'InvalidStyleRulesError';
    this.path = path;
  }
}

// ---------------------------------------------------------------- primitives ----

type Obj = Record<string, unknown>;

function fail(path: string, problem: string): never {
  throw new InvalidStyleRulesError(path, problem);
}

function obj(value: unknown, path: string): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'expected an object');
  return value as Obj;
}

function arr(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path, 'expected an array');
  return value;
}

function str(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(path, 'expected a non-empty string');
  return value;
}

/** A lowercase, trimmed, non-empty string (used for anything matched against prompts or items). */
function word(value: unknown, path: string): string {
  const s = str(value, path);
  if (s !== s.trim().toLowerCase()) fail(path, `"${s}" must be lowercase without surrounding spaces`);
  return s;
}

function words(value: unknown, path: string, { nonEmpty = false } = {}): string[] {
  const list = arr(value, path).map((v, i) => word(v, `${path}[${i}]`));
  if (nonEmpty && list.length === 0) fail(path, 'must contain at least one entry');
  return list;
}

function num(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, 'expected a number');
  if (value < min || value > max) fail(path, `${value} is outside ${min}–${max}`);
  return value;
}

function int(value: unknown, path: string, min: number, max: number): number {
  const n = num(value, path, min, max);
  if (!Number.isInteger(n)) fail(path, `${n} must be a whole number`);
  return n;
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail(path, 'expected true or false');
  return value;
}

function oneOf<T extends string>(value: unknown, options: readonly T[], path: string): T {
  const match = options.find((o) => o === value);
  if (match === undefined) fail(path, `expected one of ${options.join(', ')}`);
  return match;
}

function formality(value: unknown, path: string): Formality {
  const n = int(value, path, 0, 3);
  return n as Formality;
}

function formalityRange(value: unknown, path: string): FormalityRange {
  const o = obj(value, path);
  const min = formality(o.min, `${path}.min`);
  const max = formality(o.max, `${path}.max`);
  if (min > max) fail(path, `min (${min}) is greater than max (${max})`);
  return { min, max };
}

function seasons(value: unknown, path: string): Season[] {
  return arr(value, path).map((v, i) => oneOf(v, SEASONS, `${path}[${i}]`));
}

function categories(value: unknown, path: string): Category[] {
  return arr(value, path).map((v, i) => oneOf(v, CATEGORIES, `${path}[${i}]`));
}

function assertUnique(values: readonly string[], path: string, what: string): void {
  const seen = new Set<string>();
  values.forEach((v) => {
    if (seen.has(v)) fail(path, `duplicate ${what} "${v}"`);
    seen.add(v);
  });
}

function checkKeys(o: Obj, allowed: readonly string[], path: string, what: string): void {
  Object.keys(o).forEach((key) => {
    if (!allowed.includes(key)) fail(`${path}.${key}`, `unknown ${what} "${key}" (expected ${allowed.join(', ')})`);
  });
}

// ---------------------------------------------------------------- sections ----

function parseColor(value: unknown, path: string): ColorProfile {
  const o = obj(value, path);
  const hue = o.hue === null ? null : int(o.hue, `${path}.hue`, 0, 359);
  return {
    name: word(o.name, `${path}.name`),
    aliases: words(o.aliases, `${path}.aliases`),
    neutral: bool(o.neutral, `${path}.neutral`),
    hue,
    lightness: oneOf(o.lightness, ['light', 'mid', 'dark'] as const, `${path}.lightness`),
    temperature: oneOf(o.temperature, ['warm', 'cool', 'neutral'] as const, `${path}.temperature`),
  };
}

function parseColorPairs(value: unknown, path: string, known: ReadonlySet<string>): [string, string][] {
  return arr(value, path).map((v, i) => {
    const p = `${path}[${i}]`;
    const pair = arr(v, p);
    if (pair.length !== 2) fail(p, 'expected exactly two color names');
    const a = word(pair[0], `${p}[0]`);
    const b = word(pair[1], `${p}[1]`);
    if (!known.has(a)) fail(`${p}[0]`, `unknown color "${a}"`);
    if (!known.has(b)) fail(`${p}[1]`, `unknown color "${b}"`);
    if (a === b) fail(p, 'a pair needs two different colors');
    return [a, b];
  });
}

function parseHarmony(value: unknown, path: string, known: ReadonlySet<string>): ColorHarmonyRules {
  const o = obj(value, path);
  return {
    maxAccentColors: int(o.maxAccentColors, `${path}.maxAccentColors`, 0, 10),
    analogousWithin: num(o.analogousWithin, `${path}.analogousWithin`, 0, 180),
    complementaryTolerance: num(o.complementaryTolerance, `${path}.complementaryTolerance`, 0, 90),
    goodPairs: parseColorPairs(o.goodPairs, `${path}.goodPairs`, known),
    avoidPairs: parseColorPairs(o.avoidPairs, `${path}.avoidPairs`, known),
  };
}

function parseFormalityMap(value: unknown, path: string): Record<string, Formality> {
  const o = obj(value, path);
  const out: Record<string, Formality> = {};
  Object.entries(o).forEach(([key, v]) => {
    out[word(key, `${path} key`)] = formality(v, `${path}.${key}`);
  });
  return out;
}

function parseFormality(value: unknown, path: string): FormalityRules {
  const o = obj(value, path);
  const byCategoryRaw = obj(o.byCategory, `${path}.byCategory`);
  checkKeys(byCategoryRaw, CATEGORIES, `${path}.byCategory`, 'category');
  const byCategory: Partial<Record<Category, Formality>> = {};
  CATEGORIES.forEach((c) => {
    if (c in byCategoryRaw) byCategory[c] = formality(byCategoryRaw[c], `${path}.byCategory.${c}`);
  });
  return {
    byStyle: parseFormalityMap(o.byStyle, `${path}.byStyle`),
    byKeyword: parseFormalityMap(o.byKeyword, `${path}.byKeyword`),
    byCategory,
    default: formality(o.default, `${path}.default`),
  };
}

function parseOccasion(value: unknown, path: string): OccasionRule {
  const o = obj(value, path);
  return {
    id: word(o.id, `${path}.id`),
    label: str(o.label, `${path}.label`),
    keywords: words(o.keywords, `${path}.keywords`, { nonEmpty: true }),
    formality: formalityRange(o.formality, `${path}.formality`),
    preferKeywords: words(o.preferKeywords, `${path}.preferKeywords`),
    avoidKeywords: words(o.avoidKeywords, `${path}.avoidKeywords`),
    seasons: seasons(o.seasons, `${path}.seasons`),
    requireCategories: categories(o.requireCategories, `${path}.requireCategories`),
    tip: str(o.tip, `${path}.tip`),
  };
}

function parseStyleWord(value: unknown, path: string): StyleWordRule {
  const o = obj(value, path);
  return {
    id: word(o.id, `${path}.id`),
    label: str(o.label, `${path}.label`),
    keywords: words(o.keywords, `${path}.keywords`, { nonEmpty: true }),
    maxPieces: o.maxPieces === null ? null : int(o.maxPieces, `${path}.maxPieces`, 1, 20),
    preferNeutrals: bool(o.preferNeutrals, `${path}.preferNeutrals`),
    maxAccentColors: o.maxAccentColors === null ? null : int(o.maxAccentColors, `${path}.maxAccentColors`, 0, 10),
    monochrome: bool(o.monochrome, `${path}.monochrome`),
    preferKeywords: words(o.preferKeywords, `${path}.preferKeywords`),
    avoidKeywords: words(o.avoidKeywords, `${path}.avoidKeywords`),
    formality: o.formality === null ? null : formalityRange(o.formality, `${path}.formality`),
    tip: str(o.tip, `${path}.tip`),
  };
}

function parseSeasonKeywords(value: unknown, path: string): Record<Season, string[]> {
  const o = obj(value, path);
  checkKeys(o, SEASONS, path, 'season');
  return {
    spring: words(o.spring, `${path}.spring`, { nonEmpty: true }),
    summer: words(o.summer, `${path}.summer`, { nonEmpty: true }),
    autumn: words(o.autumn, `${path}.autumn`, { nonEmpty: true }),
    winter: words(o.winter, `${path}.winter`, { nonEmpty: true }),
  };
}

function parseCategoryKeywords(value: unknown, path: string): Partial<Record<Category, string[]>> {
  const o = obj(value, path);
  checkKeys(o, CATEGORIES, path, 'category');
  const out: Partial<Record<Category, string[]>> = {};
  CATEGORIES.forEach((c) => {
    if (c in o) out[c] = words(o[c], `${path}.${c}`, { nonEmpty: true });
  });
  return out;
}

function parseComposition(value: unknown, path: string): CompositionRules {
  const o = obj(value, path);
  return {
    maxPieces: int(o.maxPieces, `${path}.maxPieces`, 1, 20),
    matchingLeatherGroups: arr(o.matchingLeatherGroups, `${path}.matchingLeatherGroups`).map((g, i) =>
      words(g, `${path}.matchingLeatherGroups[${i}]`, { nonEmpty: true }),
    ),
    layerSeasons: seasons(o.layerSeasons, `${path}.layerSeasons`),
    lightSeasons: seasons(o.lightSeasons, `${path}.lightSeasons`),
  };
}

const WEIGHT_KEYS = [
  'colorHarmony',
  'formalityFit',
  'seasonFit',
  'styleMatch',
  'occasionKeywords',
  'feedback',
  'novelty',
  'profile',
] as const;

function parseWeights(value: unknown, path: string): ScoreWeights {
  const o = obj(value, path);
  const w = (key: (typeof WEIGHT_KEYS)[number]) => num(o[key], `${path}.${key}`, 0, 1000);
  const weights: ScoreWeights = {
    colorHarmony: w('colorHarmony'),
    formalityFit: w('formalityFit'),
    seasonFit: w('seasonFit'),
    styleMatch: w('styleMatch'),
    occasionKeywords: w('occasionKeywords'),
    feedback: w('feedback'),
    novelty: w('novelty'),
    profile: w('profile'),
  };
  if (WEIGHT_KEYS.every((k) => weights[k] === 0)) fail(path, 'at least one weight must be greater than 0');
  return weights;
}

function parseStyleAlbum(value: unknown, path: string): StyleAlbumRules {
  const o = obj(value, path);
  return {
    colorStrength: num(o.colorStrength, `${path}.colorStrength`, 0, 1),
    keywordFullShare: num(o.keywordFullShare, `${path}.keywordFullShare`, 0.01, 1),
    keywordPickFactor: num(o.keywordPickFactor, `${path}.keywordPickFactor`, 1, 10),
  };
}

function parseSource(value: unknown, path: string): StyleSource {
  const o = obj(value, path);
  const url = str(o.url, `${path}.url`);
  if (!/^https?:\/\/\S+$/.test(url)) fail(`${path}.url`, `"${url}" is not a web address`);
  return { title: str(o.title, `${path}.title`), url };
}

// ---------------------------------------------------------------- public API ----

/**
 * Validates an unknown value (e.g. parsed JSON from an edited or imported rules file) and returns a
 * fresh, well-typed StyleRules. Throws InvalidStyleRulesError naming the first bad field.
 */
export function parseStyleRules(value: unknown): StyleRules {
  const o = obj(value, 'rules');
  const updated = str(o.updated, 'rules.updated');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(updated) || Number.isNaN(Date.parse(updated))) {
    fail('rules.updated', `"${updated}" must be an ISO date like 2026-12-24`);
  }

  const colors = arr(o.colors, 'rules.colors').map((c, i) => parseColor(c, `rules.colors[${i}]`));
  if (colors.length === 0) fail('rules.colors', 'must contain at least one color');
  assertUnique(
    colors.flatMap((c) => [c.name, ...c.aliases]),
    'rules.colors',
    'color name or alias',
  );
  const knownColors = new Set(colors.flatMap((c) => [c.name, ...c.aliases]));

  const occasions = arr(o.occasions, 'rules.occasions').map((v, i) => parseOccasion(v, `rules.occasions[${i}]`));
  assertUnique(
    occasions.map((x) => x.id),
    'rules.occasions',
    'occasion id',
  );
  const styleWords = arr(o.styleWords, 'rules.styleWords').map((v, i) => parseStyleWord(v, `rules.styleWords[${i}]`));
  assertUnique(
    styleWords.map((x) => x.id),
    'rules.styleWords',
    'style word id',
  );

  const sources = arr(o.sources, 'rules.sources').map((v, i) => parseSource(v, `rules.sources[${i}]`));

  return {
    version: int(o.version, 'rules.version', 1, Number.MAX_SAFE_INTEGER),
    updated,
    colors,
    harmony: parseHarmony(o.harmony, 'rules.harmony', knownColors),
    formality: parseFormality(o.formality, 'rules.formality'),
    occasions,
    styleWords,
    seasonKeywords: parseSeasonKeywords(o.seasonKeywords, 'rules.seasonKeywords'),
    categoryKeywords: parseCategoryKeywords(o.categoryKeywords, 'rules.categoryKeywords'),
    composition: parseComposition(o.composition, 'rules.composition'),
    weights: parseWeights(o.weights, 'rules.weights'),
    styleAlbum: parseStyleAlbum(o.styleAlbum, 'rules.styleAlbum'),
    sources,
  };
}

/** The bundled rule set, validated at load time. */
export const DEFAULT_RULES: StyleRules = parseStyleRules(rawRules);

/** Resolves a color name or alias (case-insensitive, extra spaces ignored) to its profile. */
export function findColor(rules: StyleRules, name: string): ColorProfile | undefined {
  const key = name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (key === '') return undefined;
  return rules.colors.find((c) => c.name === key || c.aliases.includes(key));
}
