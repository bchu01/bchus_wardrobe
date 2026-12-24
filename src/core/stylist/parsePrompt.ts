/**
 * Turns a natural-language styling prompt into StyleConstraints using only the rules data.
 *
 * - Lowercases and splits into words; matches the longest phrase first ("date night" before
 *   "night"), with simple plural folding ("jackets" → "jacket").
 * - Vocabulary: occasion keywords, style words, season keywords, color names/aliases and
 *   category keywords from the rules, plus a few built-in fallbacks (season names, category
 *   names, color swatch names, "dressy"/"casual"-type formality words) that the rules override.
 * - Negation ("no", "not", "without", "avoid"…) applies to the following matched phrases until
 *   an unrelated word: "no black or navy" avoids both colors, "without a jacket" excludes
 *   outerwear, "not too formal" caps formality at smart-casual.
 * - Any positive category mention ("style these pants", "something with my jacket") becomes an
 *   anchor category: the look should include one item of it.
 */
import { CATEGORIES, SEASONS, SUGGESTED_COLORS, type Category, type Season } from '../models/clothing';
import { canonicalColor, stem, tokenize } from './scoring';
import type { FormalityRange, StyleConstraints, StyleRules } from './types';

type Meaning =
  | { kind: 'occasion'; id: string; formality: FormalityRange }
  | { kind: 'style'; id: string; formality: FormalityRange | null }
  | { kind: 'season'; season: Season }
  | { kind: 'color'; name: string }
  | { kind: 'category'; category: Category }
  | { kind: 'formality'; direction: 'up' | 'down' };

const NEGATIONS = new Set(['no', 'not', 'without', 'avoid', 'never', 'skip', 'except', 'dont', 'don', 'nothing', 'minus', 'exclude', 'hate', 'none']);

/** Words that may sit between a negation and what it negates ("not TOO formal", "no black OR navy"). */
const NEGATION_FILLERS = new Set(['too', 'a', 'an', 'any', 'the', 'or', 'and', 'nor', 'very', 'so', 'overly', 'really', 't', 'my', 'more', 'of', 'anything', 'wear', 'wearing']);

const STOPWORDS = new Set([
  'a', 'an', 'the', 'me', 'for', 'something', 'outfit', 'outfits', 'look', 'looks', 'suggest', 'style', 'styled', 'styling',
  'create', 'make', 'give', 'i', 'want', 'to', 'with', 'and', 'my', 'please', 'these', 'this', 'that', 'those', 'some',
  'of', 'in', 'on', 'at', 'it', 'is', 'be', 'can', 'you', 'could', 'would', 'what', 'should', 'wear', 'wearing', 'put',
  'together', 'need', 'like', 'an', 'or', 'but', 'too', 'very', 'so', 'really', 'day', 'today', 'tonight', 'around',
  'build', 'show', 'help', 'pick', 'find', 'new', 'idea', 'ideas', 'one', 'good', 'nice', 'go', 'going', 'get', 'im', 'am',
  'we', 'us', 'our', 'your', 'from', 'by', 'up', 'out', 'any', 't', 's', 'just', 'also', 'more', 'piece', 'pieces', 'how',
  'do', 'does', 'will', 'into', 'about', 'which', 'where', 'when', 'all', 'ok', 'okay', 'let', 'lets', 'try', 'time',
]);

const BUILTIN_FORMALITY: Record<'up' | 'down', string[]> = {
  up: ['dressy', 'formal', 'fancy', 'elegant', 'smart', 'dressed up', 'sharp', 'polished'],
  down: ['casual', 'relaxed', 'laid back', 'chill', 'comfy', 'comfortable', 'easygoing'],
};

const BUILTIN_SEASONS: Record<Season, string[]> = {
  spring: ['spring'],
  summer: ['summer'],
  autumn: ['autumn', 'fall'],
  winter: ['winter'],
};

const BUILTIN_CATEGORIES: Record<Category, string[]> = {
  hats: ['hat', 'hats', 'cap'],
  tops: ['top', 'tops', 'shirt'],
  belts: ['belt', 'belts'],
  bottoms: ['bottoms', 'pants', 'trousers', 'jeans'],
  outerwear: ['outerwear', 'jacket', 'coat'],
  shoes: ['shoes', 'shoe'],
  accessories: ['accessory', 'accessories'],
  other: [],
};

/** Formality words when negated: "not too formal" → up to smart-casual; "not casual" → smart and up. */
const RANGES = {
  up: { min: 2, max: 3 },
  down: { min: 0, max: 1 },
  notUp: { min: 0, max: 2 },
  notDown: { min: 2, max: 3 },
} as const satisfies Record<string, FormalityRange>;

interface Vocabulary {
  exact: Map<string, Meaning>;
  stemmed: Map<string, Meaning>;
  maxWords: number;
}

const vocabularyCache = new WeakMap<StyleRules, Vocabulary>();

function vocabularyFor(rules: StyleRules): Vocabulary {
  const cached = vocabularyCache.get(rules);
  if (cached) return cached;

  const builtins: [string, Meaning][] = [];
  for (const direction of ['up', 'down'] as const) {
    for (const word of BUILTIN_FORMALITY[direction]) builtins.push([word, { kind: 'formality', direction }]);
  }
  for (const season of SEASONS) for (const word of BUILTIN_SEASONS[season]) builtins.push([word, { kind: 'season', season }]);
  for (const category of CATEGORIES) {
    for (const word of BUILTIN_CATEGORIES[category]) builtins.push([word, { kind: 'category', category }]);
  }
  for (const color of SUGGESTED_COLORS) builtins.push([color, { kind: 'color', name: canonicalColor(rules, color) }]);

  // Rule entries, in priority order: occasions, style words, seasons, colors, categories.
  // A phrase listed more than once keeps its FIRST rule meaning; any rule beats a built-in.
  const ruleEntries: [string, Meaning][] = [];
  for (const rule of rules.occasions) {
    for (const word of [rule.id, ...rule.keywords]) ruleEntries.push([word, { kind: 'occasion', id: rule.id, formality: rule.formality }]);
  }
  for (const rule of rules.styleWords) {
    for (const word of [rule.id, ...rule.keywords]) ruleEntries.push([word, { kind: 'style', id: rule.id, formality: rule.formality }]);
  }
  for (const season of SEASONS) {
    for (const word of rules.seasonKeywords[season]) ruleEntries.push([word, { kind: 'season', season }]);
  }
  for (const profile of rules.colors) {
    for (const word of [profile.name, ...profile.aliases]) ruleEntries.push([word, { kind: 'color', name: profile.name }]);
  }
  for (const [category, words] of Object.entries(rules.categoryKeywords) as [Category, string[] | undefined][]) {
    for (const word of words ?? []) ruleEntries.push([word, { kind: 'category', category }]);
  }

  const exact = new Map<string, Meaning>();
  const stemmed = new Map<string, Meaning>();
  const fromRules = new Set<string>();
  let maxWords = 1;
  const register = (phrase: string, meaning: Meaning, isRule: boolean) => {
    const words = tokenize(phrase);
    if (words.length === 0) return;
    const key = words.join(' ');
    const stemKey = words.map(stem).join(' ');
    maxWords = Math.max(maxWords, words.length);
    if (isRule) {
      if (fromRules.has(key)) return;
      fromRules.add(key);
      exact.set(key, meaning);
      if (!fromRules.has(`~${stemKey}`)) {
        fromRules.add(`~${stemKey}`);
        stemmed.set(stemKey, meaning);
      }
    } else {
      exact.set(key, meaning);
      stemmed.set(stemKey, meaning);
    }
  };
  for (const [phrase, meaning] of builtins) register(phrase, meaning, false);
  for (const [phrase, meaning] of ruleEntries) register(phrase, meaning, true);
  const vocabulary = { exact, stemmed, maxWords };
  vocabularyCache.set(rules, vocabulary);
  return vocabulary;
}

export function emptyConstraints(): StyleConstraints {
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
  };
}

export function parsePrompt(prompt: string, rules: StyleRules): StyleConstraints {
  const { exact, stemmed, maxWords } = vocabularyFor(rules);
  const words = tokenize(prompt);
  const stems = words.map(stem);

  let occasion: { id: string; formality: FormalityRange } | null = null;
  const styleIds: string[] = [];
  const styleRanges: FormalityRange[] = [];
  const wordRanges: FormalityRange[] = [];
  const seasons = new Set<Season>();
  const includeColors = new Set<string>();
  const avoidColors = new Set<string>();
  const anchors = new Set<Category>();
  const excludes = new Set<Category>();
  const unmatched: string[] = [];

  let negating = false;
  let i = 0;
  while (i < words.length) {
    const match = longestMatch(words, stems, i, maxWords, exact, stemmed);
    if (!match) {
      const word = words[i] ?? '';
      if (NEGATIONS.has(word)) negating = true;
      else if (!NEGATION_FILLERS.has(word)) {
        negating = false;
        if (!STOPWORDS.has(word) && word.length > 1 && !/^\d+$/.test(word) && !unmatched.includes(word)) unmatched.push(word);
      }
      i += 1;
      continue;
    }
    i += match.length;
    const meaning = match.meaning;
    switch (meaning.kind) {
      case 'color':
        (negating ? avoidColors : includeColors).add(meaning.name);
        break;
      case 'category':
        (negating ? excludes : anchors).add(meaning.category);
        break;
      case 'season':
        if (!negating) seasons.add(meaning.season);
        break;
      case 'formality':
        wordRanges.push(negating ? (meaning.direction === 'up' ? RANGES.notUp : RANGES.notDown) : RANGES[meaning.direction]);
        break;
      case 'occasion':
        if (negating) {
          const opposite = negatedRange(meaning.formality);
          if (opposite) wordRanges.push(opposite);
        } else if (!occasion) {
          occasion = { id: meaning.id, formality: meaning.formality };
        }
        break;
      case 'style':
        if (negating) {
          const opposite = meaning.formality ? negatedRange(meaning.formality) : null;
          if (opposite) wordRanges.push(opposite);
        } else if (!styleIds.includes(meaning.id)) {
          styleIds.push(meaning.id);
          if (meaning.formality) styleRanges.push(meaning.formality);
        }
        break;
    }
  }

  const occasionRule = occasion ? rules.occasions.find((o) => o.id === occasion.id) : undefined;
  for (const season of occasionRule?.seasons ?? []) seasons.add(season);

  // Occasion first; then explicit formality words, then style words, each narrowing the range
  // only when the narrowed range is non-empty (so the occasion wins a conflict).
  let formality: FormalityRange | null = occasion?.formality ?? null;
  for (const range of [...wordRanges, ...styleRanges]) {
    formality = formality ? (intersect(formality, range) ?? formality) : range;
  }

  const styleCaps = styleIds.flatMap((id) => {
    const cap = rules.styleWords.find((s) => s.id === id)?.maxPieces;
    return cap === null || cap === undefined ? [] : [cap];
  });

  for (const color of avoidColors) includeColors.delete(color);
  for (const category of excludes) anchors.delete(category);

  return {
    occasionId: occasion?.id ?? null,
    formality,
    seasons: SEASONS.filter((s) => seasons.has(s)),
    styleWordIds: styleIds,
    includeColors: [...includeColors],
    avoidColors: [...avoidColors],
    anchorCategories: [...anchors],
    excludeCategories: [...excludes],
    maxPieces: styleCaps.length > 0 ? Math.min(...styleCaps) : null,
    unmatched,
  };
}

function longestMatch(
  words: readonly string[],
  stems: readonly string[],
  start: number,
  maxWords: number,
  exact: ReadonlyMap<string, Meaning>,
  stemmed: ReadonlyMap<string, Meaning>,
): { meaning: Meaning; length: number } | null {
  for (let length = Math.min(maxWords, words.length - start); length >= 1; length -= 1) {
    const meaning =
      exact.get(words.slice(start, start + length).join(' ')) ?? stemmed.get(stems.slice(start, start + length).join(' '));
    if (meaning) return { meaning, length };
  }
  return null;
}

/** The formality range implied by negating a dressy (→ not too formal) or relaxed (→ not casual) range. */
function negatedRange(range: FormalityRange): FormalityRange | null {
  if (range.min >= 2) return RANGES.notUp;
  if (range.max <= 1) return RANGES.notDown;
  return null;
}

function intersect(a: FormalityRange, b: FormalityRange): FormalityRange | null {
  const min = Math.max(a.min, b.min);
  const max = Math.min(a.max, b.max);
  if (min > max) return null;
  return { min: a.min >= b.min ? a.min : b.min, max: a.max <= b.max ? a.max : b.max };
}
