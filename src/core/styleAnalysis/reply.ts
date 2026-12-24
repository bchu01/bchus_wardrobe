/**
 * Pure validation and merging of the model's replies. Nothing from a reply is trusted: unknown style words,
 * colors, categories and item ids are dropped, strings are trimmed and clamped, keywords lowercased.
 */
import {
  AI_ANALYSIS_LIMITS,
  isStyleFormality,
  type AiOutfitFormula,
  type AiShoppingSuggestion,
  type AiStyleAnalysis,
  type StyleFormality,
} from '../models/styleProfile';
import type { AnalysisVocabulary } from './prompt';
import { StyleAnalysisError } from './types';

/** One chunk's validated reply plus how many photos it covered. */
export type ChunkResult = Omit<AiStyleAnalysis, 'analyzedAt' | 'model'>;

export interface ReplyContext {
  vocabulary: AnalysisVocabulary;
  /** Ids of the items actually in the wardrobe. */
  itemIds: ReadonlySet<string>;
}

const L = AI_ANALYSIS_LIMITS;
const KEYWORD = /^[\p{L}\p{N}][\p{L}\p{N} '&/-]*$/u;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Trimmed single-spaced text clamped to `max`, or '' for anything that isn't a string. */
function text(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/** Lowercased, de-duplicated values from `value` that are in `allowed`, in order, at most `max`. */
function allowedList(value: unknown, allowed: ReadonlySet<string>, max: number): string[] {
  const out = new Set<string>();
  for (const v of strings(value)) {
    const key = v.toLowerCase().trim();
    if (allowed.has(key)) out.add(key);
  }
  return [...out].slice(0, max);
}

function keywordList(value: unknown, max: number): string[] {
  const out = new Set<string>();
  for (const v of strings(value)) {
    const key = v.toLowerCase().replace(/\s+/g, ' ').trim();
    if (key.length > 0 && key.length <= L.keywordLength && KEYWORD.test(key)) out.add(key);
  }
  return [...out].slice(0, max);
}

/** Words that aren't garments, silhouettes or fabrics (colors and aesthetics have their own lists). */
const GENERIC_KEYWORDS = new Set(['casual', 'smart', 'formal', 'dressy', 'neutral', 'neutrals', 'style', 'outfit', 'look', 'fashion']);

/** Album keywords without colors, aesthetic words or generic words, which local models tend to repeat here. */
function garmentKeywords(value: unknown, max: number, vocabulary: AnalysisVocabulary): string[] {
  const excluded = new Set<string>([
    ...GENERIC_KEYWORDS,
    ...vocabulary.colors,
    ...vocabulary.styleWords.flatMap((s) => [s.id, s.label.toLowerCase()]),
  ]);
  return keywordList(value, Number.MAX_SAFE_INTEGER)
    .filter((k) => !excluded.has(k))
    .slice(0, max);
}

function idList(value: unknown, itemIds: ReadonlySet<string>, max: number): string[] {
  return [...new Set(strings(value).filter((id) => itemIds.has(id)))].slice(0, max);
}

function formality(value: unknown): StyleFormality | null {
  return isStyleFormality(value) ? value : null;
}

/**
 * Validates one parsed reply. Throws StyleAnalysisError('invalid-reply') when it isn't an analysis at all;
 * otherwise drops every bad entry and returns what's left.
 */
export function normalizeChunkReply(raw: unknown, photoCount: number, context: ReplyContext): ChunkResult {
  if (!isRecord(raw) || typeof raw.summary !== 'string') throw new StyleAnalysisError('invalid-reply');
  const { vocabulary, itemIds } = context;
  const styleWords = new Set(vocabulary.styleWords.map((s) => s.id));
  const colors = new Set(vocabulary.colors);
  const categories = new Set(vocabulary.categories);

  const formulas: AiOutfitFormula[] = [];
  for (const entry of Array.isArray(raw.formulas) ? raw.formulas : []) {
    if (!isRecord(entry)) continue;
    const name = text(entry.name, L.formulaName);
    if (!name || formulas.some((f) => f.name.toLowerCase() === name.toLowerCase())) continue;
    formulas.push({
      name,
      description: text(entry.description, L.formulaDescription),
      pieceKeywords: keywordList(entry.pieceKeywords, L.pieceKeywords),
      ownedItemIds: idList(entry.ownedItemIds, itemIds, L.ownedItemIds),
    });
  }

  const shoppingList: AiShoppingSuggestion[] = [];
  for (const entry of Array.isArray(raw.shoppingList) ? raw.shoppingList : []) {
    if (!isRecord(entry)) continue;
    const name = text(entry.name, L.suggestionName);
    const category = typeof entry.category === 'string' ? entry.category.toLowerCase().trim() : '';
    if (!name || !categories.has(category)) continue;
    if (shoppingList.some((s) => s.name.toLowerCase() === name.toLowerCase())) continue;
    const color = typeof entry.color === 'string' ? entry.color.toLowerCase().trim() : '';
    shoppingList.push({
      name,
      category,
      color: colors.has(color) ? color : null,
      reason: text(entry.reason, L.suggestionReason),
      pairsWithItemIds: idList(entry.pairsWithItemIds, itemIds, L.pairsWithItemIds),
    });
  }

  return {
    photoCount,
    summary: text(raw.summary, L.summary),
    styleWords: allowedList(raw.styleWords, styleWords, L.styleWords),
    colors: allowedList(raw.colors, colors, L.colors),
    keywords: garmentKeywords(raw.keywords, L.keywords, vocabulary),
    formalityLean: formality(raw.formalityLean),
    formulas: formulas.slice(0, L.formulas),
    shoppingList: shoppingList.slice(0, L.shoppingList),
  };
}

/**
 * Ranks values across chunks: a value earns more the earlier it appears in a chunk's list and the more photos that
 * chunk covered. Ties keep first-seen order.
 */
function rankAcross(lists: { values: readonly string[]; weight: number }[], max: number): string[] {
  const scores = new Map<string, number>();
  for (const { values, weight } of lists) {
    values.forEach((value, index) => {
      scores.set(value, (scores.get(value) ?? 0) + (weight * (values.length - index)) / values.length);
    });
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([value]) => value);
}

function mergeByName<T extends { name: string }>(groups: readonly (readonly T[])[], max: number, combine: (a: T, b: T) => T): T[] {
  const merged: T[] = [];
  // Interleave chunks so every chunk gets a fair share of the capped list.
  const longest = Math.max(0, ...groups.map((g) => g.length));
  for (let i = 0; i < longest; i += 1) {
    for (const group of groups) {
      const entry = group[i];
      if (!entry) continue;
      const at = merged.findIndex((m) => m.name.toLowerCase() === entry.name.toLowerCase());
      if (at >= 0) {
        const existing = merged[at];
        if (existing) merged[at] = combine(existing, entry);
      } else {
        merged.push(entry);
      }
    }
  }
  return merged.slice(0, max);
}

const unionIds = (a: readonly string[], b: readonly string[], max: number) => [...new Set([...a, ...b])].slice(0, max);

/**
 * Combines the chunks of one run into a single result, on device (no extra request): lists are ranked and
 * de-duplicated, formality is the photo-weighted average of the chunks that had one, the summary comes from the
 * chunk that covered the most photos, and formulas / suggestions with the same name are merged.
 */
export function mergeChunkResults(results: readonly ChunkResult[]): ChunkResult {
  const first = results[0];
  if (!first) throw new StyleAnalysisError('invalid-reply');
  if (results.length === 1) return first;

  const weighted = (pick: (r: ChunkResult) => readonly string[]) => results.map((r) => ({ values: pick(r), weight: r.photoCount }));
  const leaning = results.filter((r) => r.formalityLean !== null);
  const leanWeight = leaning.reduce((sum, r) => sum + r.photoCount, 0);
  const lean =
    leanWeight > 0 ? Math.round(leaning.reduce((sum, r) => sum + (r.formalityLean ?? 0) * r.photoCount, 0) / leanWeight) : null;
  const largest = results.reduce((best, r) => (r.photoCount > best.photoCount ? r : best), first);

  return {
    photoCount: results.reduce((sum, r) => sum + r.photoCount, 0),
    summary: largest.summary,
    styleWords: rankAcross(weighted((r) => r.styleWords), L.styleWords),
    colors: rankAcross(weighted((r) => r.colors), L.colors),
    keywords: rankAcross(weighted((r) => r.keywords), L.keywords),
    formalityLean: formality(lean),
    formulas: mergeByName(
      results.map((r) => r.formulas),
      L.formulas,
      (a, b) => ({
        ...a,
        description: a.description || b.description,
        pieceKeywords: [...new Set([...a.pieceKeywords, ...b.pieceKeywords])].slice(0, L.pieceKeywords),
        ownedItemIds: unionIds(a.ownedItemIds, b.ownedItemIds, L.ownedItemIds),
      }),
    ),
    shoppingList: mergeByName(
      results.map((r) => r.shoppingList),
      L.shoppingList,
      (a, b) => ({
        ...a,
        color: a.color ?? b.color,
        reason: a.reason || b.reason,
        pairsWithItemIds: unionIds(a.pairsWithItemIds, b.pairsWithItemIds, L.pairsWithItemIds),
      }),
    ),
  };
}
