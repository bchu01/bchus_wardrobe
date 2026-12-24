import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { AI_ANALYSIS_LIMITS, isAiStyleAnalysis, type AiStyleAnalysis, type InspirationPhoto } from '../src/core/models/styleProfile';
import { readStructuredReply, STYLE_ANALYSIS_MODEL, toStyleAnalysisError } from '../src/core/styleAnalysis/anthropicClient';
import { applyAnalysis } from '../src/core/styleAnalysis/apply';
import { buildChunkText, buildWardrobeList, STYLE_ANALYSIS_REPLY_SCHEMA, type AnalysisVocabulary } from '../src/core/styleAnalysis/prompt';
import { mergeChunkResults, normalizeChunkReply, type ChunkResult } from '../src/core/styleAnalysis/reply';
import { chunkEvenly, MAX_ANALYSIS_PHOTOS, runStyleAnalysis, selectAnalysisPhotos } from '../src/core/styleAnalysis/run';
import { StyleAnalysisError, type StyleAnalysisClient, type StyleAnalysisRequest } from '../src/core/styleAnalysis/types';
import { first, makeItem } from './fixtures';

const vocabulary: AnalysisVocabulary = {
  styleWords: [
    { id: 'minimalist', label: 'Minimalist' },
    { id: 'classic', label: 'Classic' },
    { id: 'streetwear', label: 'Streetwear' },
  ],
  colors: ['black', 'white', 'navy', 'beige', 'brown'],
  categories: ['tops', 'bottoms', 'shoes', 'outerwear'],
};

const knit = makeItem({ id: 'knit', name: 'Cream knit', colors: ['cream'], styles: ['smart'] });
const trousers = makeItem({ id: 'trousers', name: 'Wide-leg trousers', category: 'bottoms', colors: ['black'] });
const wardrobe = [knit, trousers];
const context = { vocabulary, itemIds: new Set(wardrobe.map((i) => i.id)) };

const goodReply = {
  summary: '  Relaxed   tailoring in neutrals. ',
  styleWords: ['Minimalist', 'classic'],
  colors: ['black', 'Beige'],
  keywords: ['Wide-Leg', 'linen', 'loafers'],
  formalityLean: 2,
  formulas: [
    { name: 'Relaxed tailoring', description: 'Knit, wide-leg trousers, loafers', pieceKeywords: ['knit', 'wide-leg'], ownedItemIds: ['knit', 'trousers'] },
  ],
  shoppingList: [
    { name: 'Brown suede loafers', category: 'shoes', color: 'brown', reason: 'Finishes the tailoring.', pairsWithItemIds: ['trousers'] },
  ],
};

describe('normalizeChunkReply', () => {
  it('drops colors, aesthetics and generic words from the garment keywords', () => {
    const result = normalizeChunkReply(
      { ...goodReply, keywords: ['navy', 'Minimalist', 'classic', 'smart', 'casual', 'sweater', 'chinos'] },
      2,
      context,
    );
    expect(result.keywords).toEqual(['sweater', 'chinos']);
  });

  it('keeps a good reply, trimming and lowercasing', () => {
    const result = normalizeChunkReply(goodReply, 12, context);
    expect(result).toEqual({
      photoCount: 12,
      summary: 'Relaxed tailoring in neutrals.',
      styleWords: ['minimalist', 'classic'],
      colors: ['black', 'beige'],
      keywords: ['wide-leg', 'linen', 'loafers'],
      formalityLean: 2,
      formulas: [goodReply.formulas[0]],
      shoppingList: [goodReply.shoppingList[0]],
    });
  });

  it('drops unknown ids, style words, colors and categories', () => {
    const result = normalizeChunkReply(
      {
        ...goodReply,
        styleWords: ['goth', 'classic', 'classic'],
        colors: ['chartreuse', 'navy'],
        formalityLean: 7,
        formulas: [{ name: 'Look', description: 'x', pieceKeywords: [], ownedItemIds: ['invented', 'knit'] }],
        shoppingList: [
          { name: 'Hat', category: 'hats-and-more', color: 'navy', reason: 'r', pairsWithItemIds: [] },
          { name: 'Boots', category: 'Shoes', color: 'chartreuse', reason: 'r', pairsWithItemIds: ['ghost', 'knit'] },
        ],
      },
      3,
      context,
    );
    expect(result.styleWords).toEqual(['classic']);
    expect(result.colors).toEqual(['navy']);
    expect(result.formalityLean).toBeNull();
    expect(first(result.formulas).ownedItemIds).toEqual(['knit']);
    expect(result.shoppingList).toEqual([{ name: 'Boots', category: 'shoes', color: null, reason: 'r', pairsWithItemIds: ['knit'] }]);
  });

  it('rejects replies that are not an analysis at all', () => {
    for (const junk of [null, 'text', 42, [], { styleWords: [] }, { summary: 5 }]) {
      expect(() => normalizeChunkReply(junk, 1, context)).toThrow(StyleAnalysisError);
    }
  });

  it('survives junk entries inside an otherwise valid reply', () => {
    const result = normalizeChunkReply(
      {
        summary: 'Mixed.',
        styleWords: 'minimalist',
        colors: [1, null, 'white'],
        keywords: ['<script>', '', 'ok knit', 'x'.repeat(200)],
        formalityLean: '2',
        formulas: [null, 'formula', { name: '' }, { name: 'Real', description: 3, pieceKeywords: 'knit', ownedItemIds: {} }],
        shoppingList: { name: 'nope' },
      },
      1,
      context,
    );
    expect(result).toMatchObject({ styleWords: [], colors: ['white'], keywords: ['ok knit'], formalityLean: null, shoppingList: [] });
    expect(result.formulas).toEqual([{ name: 'Real', description: '', pieceKeywords: [], ownedItemIds: [] }]);
  });

  it('clamps oversized replies to the limits', () => {
    const many = (n: number, make: (i: number) => unknown) => Array.from({ length: n }, (_, i) => make(i));
    const result = normalizeChunkReply(
      {
        summary: 'word '.repeat(1000),
        styleWords: vocabulary.styleWords.map((s) => s.id),
        colors: vocabulary.colors,
        keywords: many(100, (i) => `kw${i}`),
        formalityLean: 1,
        formulas: many(20, (i) => ({ name: `F${i}`, description: 'd'.repeat(1000), pieceKeywords: many(30, (j) => `p${j}`), ownedItemIds: ['knit'] })),
        shoppingList: many(20, (i) => ({ name: `S${i}`, category: 'tops', color: null, reason: 'r'.repeat(1000), pairsWithItemIds: [] })),
      },
      1,
      context,
    );
    expect(result.summary.length).toBeLessThanOrEqual(AI_ANALYSIS_LIMITS.summary);
    expect(result.keywords).toHaveLength(AI_ANALYSIS_LIMITS.keywords);
    expect(result.formulas).toHaveLength(AI_ANALYSIS_LIMITS.formulas);
    expect(first(result.formulas).description.length).toBeLessThanOrEqual(AI_ANALYSIS_LIMITS.formulaDescription);
    expect(first(result.formulas).pieceKeywords).toHaveLength(AI_ANALYSIS_LIMITS.pieceKeywords);
    expect(result.shoppingList).toHaveLength(AI_ANALYSIS_LIMITS.shoppingList);
    // A clamped result is a valid stored analysis.
    expect(isAiStyleAnalysis({ ...result, analyzedAt: '2026-12-24T00:00:00.000Z', model: 'm' })).toBe(true);
  });
});

describe('mergeChunkResults', () => {
  const chunk = (overrides: Partial<ChunkResult>): ChunkResult => ({
    photoCount: 10,
    summary: '',
    styleWords: [],
    colors: [],
    keywords: [],
    formalityLean: null,
    formulas: [],
    shoppingList: [],
    ...overrides,
  });

  it('returns a single chunk unchanged', () => {
    const only = normalizeChunkReply(goodReply, 5, context);
    expect(mergeChunkResults([only])).toBe(only);
  });

  it('ranks, de-duplicates and combines chunks', () => {
    const merged = mergeChunkResults([
      chunk({
        photoCount: 20,
        summary: 'Big chunk.',
        styleWords: ['minimalist', 'classic'],
        colors: ['black', 'white'],
        formalityLean: 2,
        formulas: [{ name: 'Tailoring', description: 'a', pieceKeywords: ['knit'], ownedItemIds: ['knit'] }],
        shoppingList: [{ name: 'Loafers', category: 'shoes', color: null, reason: 'r', pairsWithItemIds: ['knit'] }],
      }),
      chunk({
        photoCount: 5,
        summary: 'Small chunk.',
        styleWords: ['streetwear', 'classic'],
        colors: ['white'],
        formalityLean: 0,
        formulas: [{ name: 'tailoring', description: '', pieceKeywords: ['loafers'], ownedItemIds: ['trousers'] }],
        shoppingList: [{ name: 'loafers', category: 'shoes', color: 'brown', reason: '', pairsWithItemIds: ['trousers'] }],
      }),
    ]);
    expect(merged.photoCount).toBe(25);
    expect(merged.summary).toBe('Big chunk.');
    expect(merged.styleWords).toEqual(['minimalist', 'classic', 'streetwear']);
    // black 20·1 vs white 20·½ + 5·1
    expect(merged.colors).toEqual(['black', 'white']);
    // (2·20 + 0·5) / 25 = 1.6 → 2
    expect(merged.formalityLean).toBe(2);
    expect(merged.formulas).toEqual([{ name: 'Tailoring', description: 'a', pieceKeywords: ['knit', 'loafers'], ownedItemIds: ['knit', 'trousers'] }]);
    expect(merged.shoppingList).toEqual([{ name: 'Loafers', category: 'shoes', color: 'brown', reason: 'r', pairsWithItemIds: ['knit', 'trousers'] }]);
  });

  it('keeps formality null when no chunk had one', () => {
    expect(mergeChunkResults([chunk({}), chunk({})]).formalityLean).toBeNull();
  });
});

describe('photo selection and chunking', () => {
  const photo = (i: number) => ({ createdAt: `2026-12-${String(i).padStart(2, '0')}T00:00:00.000Z`, i });

  it('keeps the newest photos up to the cap', () => {
    const photos = Array.from({ length: 31 }, (_, i) => photo(i % 28 + 1));
    const { selected, skipped } = selectAnalysisPhotos([...photos, ...photos]);
    expect(selected).toHaveLength(MAX_ANALYSIS_PHOTOS);
    expect(skipped).toBe(62 - MAX_ANALYSIS_PHOTOS);
    expect(first(selected).createdAt >= first([...selected].reverse()).createdAt).toBe(true);
  });

  it('splits evenly into the fewest chunks', () => {
    expect(chunkEvenly([], 20)).toEqual([]);
    expect(chunkEvenly(Array.from({ length: 20 }, (_, i) => i), 20).map((c) => c.length)).toEqual([20]);
    expect(chunkEvenly(Array.from({ length: 25 }, (_, i) => i), 20).map((c) => c.length)).toEqual([13, 12]);
    expect(chunkEvenly(Array.from({ length: 40 }, (_, i) => i), 20).map((c) => c.length)).toEqual([20, 20]);
  });
});

describe('prompt', () => {
  it('lists the wardrobe as text (id, name, category, colors, styles) without photos or notes', () => {
    const item = makeItem({
      id: 'abc',
      name: 'Navy | blazer\nwith newline',
      category: 'outerwear',
      colors: ['navy'],
      styles: ['smart'],
      notes: 'private note',
      tags: ['secret-tag'],
      imageId: 'image-xyz',
    });
    const list = buildWardrobeList([item]);
    expect(list).toBe('abc | Navy blazer with newline | outerwear | navy | smart');
    expect(list).not.toContain('private note');
    expect(list).not.toContain('secret-tag');
    expect(list).not.toContain('image-xyz');
    expect(buildWardrobeList([])).toBe('(no items yet)');
  });

  it('includes the allowed values and the wardrobe list', () => {
    const text = buildChunkText({ photoCount: 13, chunk: 1, chunks: 2, wardrobe, vocabulary });
    expect(text).toContain('13 outfit photos');
    expect(text).toContain('part 2 of 2');
    expect(text).toContain('minimalist (Minimalist)');
    expect(text).toContain('navy');
    expect(text).toContain('shoes');
    expect(text).toContain('knit | Cream knit | tops | cream | smart');
  });

  it('uses only standard JSON Schema keywords in the reply schema', () => {
    expect(JSON.stringify(STYLE_ANALYSIS_REPLY_SCHEMA)).not.toMatch(/nullable/);
  });
});

/** Mock provider: records requests and returns canned replies; never touches the network. */
function mockClient(reply: (request: StyleAnalysisRequest, call: number) => unknown): StyleAnalysisClient & { requests: StyleAnalysisRequest[] } {
  const requests: StyleAnalysisRequest[] = [];
  return {
    model: 'mock-model',
    requests,
    analyze: (request) => {
      requests.push(request);
      return Promise.resolve(reply(request, requests.length));
    },
  };
}

const albumPhoto = (i: number): InspirationPhoto => ({
  id: `p${i}`,
  // Synthetic bytes only (never real photos).
  blob: new Blob([new Uint8Array([255, 216, i])], { type: 'image/jpeg' }),
  thumbnail: new Blob([new Uint8Array([i])], { type: 'image/jpeg' }),
  width: 10,
  height: 10,
  colors: [],
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
});

const encodePhoto = (blob: Blob) => blob.arrayBuffer().then((b) => ({ mediaType: 'image/jpeg' as const, data: String(new Uint8Array(b)[2]) }));

describe('runStyleAnalysis', () => {
  it('sends the newest 40 photos in two requests and merges the replies', async () => {
    const client = mockClient(() => goodReply);
    const progress: string[] = [];
    const run = await runStyleAnalysis({
      photos: Array.from({ length: 45 }, (_, i) => albumPhoto(i)),
      wardrobe,
      vocabulary,
      client,
      encodePhoto,
      onProgress: (p) => progress.push(`${p.phase}:${p.chunk}/${p.chunks}`),
      now: () => new Date('2026-12-24T10:00:00.000Z'),
    });
    expect(client.requests).toHaveLength(2);
    expect(client.requests.map((r) => r.images.length)).toEqual([20, 20]);
    // Newest first: photo 44 is in the first request, photos 0–4 are skipped.
    expect(first(first(client.requests).images).data).toBe('44');
    expect(client.requests.flatMap((r) => r.images.map((img) => img.data))).not.toContain('4');
    expect(first(client.requests).text).toContain('knit | Cream knit');
    expect(progress).toEqual(['preparing:0/2', 'analysing:0/2', 'preparing:1/2', 'analysing:1/2']);
    expect(run.skipped).toBe(5);
    expect(run.analysis).toMatchObject({ analyzedAt: '2026-12-24T10:00:00.000Z', model: 'mock-model', photoCount: 40 });
    expect(isAiStyleAnalysis(run.analysis)).toBe(true);
  });

  it('leaves out photos that cannot be prepared', async () => {
    const client = mockClient(() => goodReply);
    const failing = vi.fn((blob: Blob) => (blob.size === 3 ? Promise.reject(new Error('bad')) : encodePhoto(blob)));
    const broken = { ...albumPhoto(1), blob: new Blob([new Uint8Array([1, 2, 3])]) };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const run = await runStyleAnalysis({ photos: [broken, { ...albumPhoto(2), blob: new Blob([new Uint8Array([1, 2, 3, 4])]) }], wardrobe, vocabulary, client, encodePhoto: failing });
    expect(run.unreadable).toBe(1);
    expect(run.analysis.photoCount).toBe(1);
    vi.restoreAllMocks();
  });

  it('stops before the next request when cancelled and discards the result', async () => {
    const controller = new AbortController();
    const client = mockClient(() => {
      controller.abort();
      return goodReply;
    });
    await expect(
      runStyleAnalysis({ photos: Array.from({ length: 30 }, (_, i) => albumPhoto(i)), wardrobe, vocabulary, client, encodePhoto, signal: controller.signal }),
    ).rejects.toMatchObject({ kind: 'cancelled' });
    expect(client.requests).toHaveLength(1);
  });

  it('fails clearly with no photos and passes provider errors through', async () => {
    await expect(runStyleAnalysis({ photos: [], wardrobe, vocabulary, client: mockClient(() => goodReply), encodePhoto })).rejects.toMatchObject({
      kind: 'no-photos',
    });
    const failing: StyleAnalysisClient = { model: 'm', analyze: () => Promise.reject(new StyleAnalysisError('auth')) };
    await expect(runStyleAnalysis({ photos: [albumPhoto(1)], wardrobe, vocabulary, client: failing, encodePhoto })).rejects.toMatchObject({ kind: 'auth' });
    await expect(
      runStyleAnalysis({ photos: [albumPhoto(1)], wardrobe, vocabulary, client: mockClient(() => 'not json object'), encodePhoto }),
    ).rejects.toMatchObject({ kind: 'invalid-reply' });
  });
});

describe('Anthropic client helpers (no network)', () => {
  const textReply = (text: string) => [{ type: 'text' as const, text, citations: null }];

  it('pins the model id', () => {
    expect(STYLE_ANALYSIS_MODEL).toBe('claude-opus-5-6');
  });

  it('checks stop_reason before reading the reply', () => {
    expect(readStructuredReply({ stop_reason: 'end_turn', content: textReply('{"summary":"x"}') })).toEqual({ summary: 'x' });
    const kind = (stop: Anthropic.StopReason, text = '{}') => {
      try {
        readStructuredReply({ stop_reason: stop, content: textReply(text) });
        return 'ok';
      } catch (error) {
        return error instanceof StyleAnalysisError ? error.kind : 'other';
      }
    };
    expect(kind('refusal')).toBe('refusal');
    expect(kind('max_tokens')).toBe('truncated');
    expect(kind('schema_enforcement_failed')).toBe('schema');
    expect(kind('tool_use')).toBe('invalid-reply');
    expect(kind('end_turn', '{"cut off')).toBe('invalid-reply');
  });

  it('maps typed SDK errors to friendly messages', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const headers = new Headers();
    const kindOf = (error: unknown) => toStyleAnalysisError(error, { default: Anthropic }).kind;
    expect(kindOf(new Anthropic.AuthenticationError(401, undefined, 'bad key', headers))).toBe('auth');
    expect(kindOf(new Anthropic.RateLimitError(429, undefined, 'slow down', headers))).toBe('rate-limit');
    expect(kindOf(new Anthropic.APIConnectionError({ message: 'offline' }))).toBe('offline');
    expect(kindOf(new Anthropic.InternalServerError(529, undefined, 'overloaded', headers))).toBe('overloaded');
    expect(kindOf(new Anthropic.APIError(402, undefined, 'billing', headers))).toBe('billing');
    expect(kindOf(new Error('boom'))).toBe('unknown');
    expect(toStyleAnalysisError(new Anthropic.AuthenticationError(401, undefined, 'x', headers), { default: Anthropic }).message).toMatch(
      /API key was rejected/,
    );
    vi.restoreAllMocks();
  });
});

describe('applyAnalysis', () => {
  const ai: AiStyleAnalysis = {
    analyzedAt: '2026-12-24T00:00:00.000Z',
    model: 'm',
    photoCount: 3,
    summary: 's',
    styleWords: ['minimalist', 'classic'],
    colors: ['navy', 'red', 'white'],
    keywords: [],
    formalityLean: 2,
    formulas: [],
    shoppingList: [],
  };
  const current = { favoriteColors: ['white'], avoidColors: ['red'], styleWords: ['classic'], formalityLean: 1 as const, updatedAt: 'x' };

  it('merges colors and aesthetics without touching avoided colors or an answered formality', () => {
    expect(applyAnalysis(current, ai, true)).toEqual({
      favoriteColors: ['white', 'navy'],
      avoidColors: ['red'],
      styleWords: ['classic', 'minimalist'],
      formalityLean: 1,
      ai,
    });
  });

  it('fills in formality only when unanswered, and can leave answers alone', () => {
    expect(applyAnalysis(null, ai, true).formalityLean).toBe(2);
    expect(applyAnalysis(current, ai, false)).toEqual({ ...current, updatedAt: undefined, ai });
  });
});
