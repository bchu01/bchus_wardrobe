import { describe, expect, it } from 'vitest';
import type { ClothingItem } from '../src/core/models/clothing';
import { emptyStyleProfile, type AiStyleAnalysis, type StyleProfile } from '../src/core/models/styleProfile';
import { albumShoppingList, rerankGapsForProfile } from '../src/core/services/styleShopping';
import type { GapSuggestion } from '../src/core/services/wardrobeGaps';
import type { Staple } from '../src/core/stylist/rules/staples';
import { suggestOutfits } from '../src/core/stylist/rulesStylist';
import { albumKeywordsMatched, prepareProfile, scoreOutfit, setKey } from '../src/core/stylist/scoring';
import { suggestInMyStyle } from '../src/core/stylist/styleFormulas';
import { planWeek } from '../src/core/stylist/weekPlanner';
import { buildStylistProfile } from '../src/core/stylist/stylistProfile';
import type { StylistProfile } from '../src/core/stylist/types';
import { makeItem } from './fixtures';
import { constraintsOf, fixtureRules, fixtureWardrobe, makeContext, makeRequest, seeded } from './stylistFixtures';

const NOW = '2026-12-24T00:00:00.000Z';
const rules = fixtureRules();

function analysis(overrides: Partial<AiStyleAnalysis> = {}): AiStyleAnalysis {
  return {
    analyzedAt: NOW,
    model: 'test-model',
    photoCount: 4,
    summary: 'Relaxed tailoring in warm neutrals.',
    styleWords: [],
    colors: [],
    keywords: [],
    formalityLean: null,
    formulas: [],
    shoppingList: [],
    ...overrides,
  };
}

const withAi = (ai: AiStyleAnalysis | null, survey: Partial<StyleProfile> | null = null): StylistProfile => ({
  profile: survey ? { ...emptyStyleProfile(NOW), ...survey } : null,
  palette: [],
  ai,
});

describe('stylist profile with a style album analysis', () => {
  it('builds a profile from the analysis alone', () => {
    const ai = analysis({ keywords: ['loafers'] });
    const built = buildStylistProfile({ ...emptyStyleProfile(NOW), ai }, []);
    expect(built).toEqual({ profile: null, palette: [], ai });
    expect(buildStylistProfile({ ...emptyStyleProfile(NOW), ai: null }, [])).toBeNull();
  });

  it('merges album style words and uses the album formality only when the survey has none', () => {
    const ai = analysis({ styleWords: ['minimalist'], formalityLean: 2 });
    const fromAlbum = prepareProfile(withAi(ai), rules);
    expect(fromAlbum?.styleWords.map((s) => s.id)).toEqual(['minimalist']);
    expect(fromAlbum?.formalityLean).toBe(2);
    const surveyed = prepareProfile(withAi(ai, { formalityLean: 0, styleWords: ['monochrome'] }), rules);
    expect(surveyed?.formalityLean).toBe(0);
    expect(surveyed?.styleWords.map((s) => s.id)).toEqual(['monochrome', 'minimalist']);
  });

  it('matches keyword phrases or their last word', () => {
    const words = ['brown', 'loafer', '|'];
    expect(albumKeywordsMatched(words, ['loafers', 'suede loafers', 'wide-leg'])).toEqual(['loafers', 'suede loafers']);
  });
});

describe('style album in scoring', () => {
  const { items, list } = fixtureWardrobe();
  const smart = [items.oxford, items.trousers, items.loafers];
  const casual = [items.tee, items.jeans, items.sneakers];

  it('boosts looks with album keywords and names them in one reason', () => {
    const ctx = makeContext(list, { profile: withAi(analysis({ keywords: ['loafers', 'trousers'] })) });
    const fits = scoreOutfit(smart, constraintsOf(), rules, ctx);
    const other = scoreOutfit(casual, constraintsOf(), rules, ctx);
    expect(fits.components.profile).toBeGreaterThan(other.components.profile ?? 1);
    expect(fits.score).toBeGreaterThan(scoreOutfit(smart, constraintsOf(), rules, makeContext(list)).score - 1);
    expect(fits.reasons).toContain('Matches your style album: trousers and loafers');
    expect(fits.reasons.filter((r) => r.startsWith('Matches your style')).length).toBe(1);
  });

  it('treats album colors as slightly weaker favorites', () => {
    const album = scoreOutfit(casual, constraintsOf(), rules, makeContext(list, { profile: withAi(analysis({ colors: ['blue'] })) }));
    const survey = scoreOutfit(casual, constraintsOf(), rules, makeContext(list, { profile: withAi(null, { favoriteColors: ['blue'] }) }));
    const none = scoreOutfit(casual, constraintsOf(), rules, makeContext(list, { profile: withAi(analysis({ colors: ['red'] })) }));
    expect(album.components.profile).toBeLessThan(survey.components.profile ?? 0);
    expect(album.components.profile).toBeGreaterThan(none.components.profile ?? 1);
    expect(album.reasons).toContain('Matches your style album: blue');
  });

  it('still penalises avoided colors even when the album likes them', () => {
    const profile = withAi(analysis({ colors: ['blue'], keywords: ['jeans'] }), { avoidColors: ['blue'] });
    const result = scoreOutfit(casual, constraintsOf(), rules, makeContext(list, { profile }));
    const liked = scoreOutfit(casual, constraintsOf(), rules, makeContext(list, { profile: withAi(profile.ai) }));
    expect(result.score).toBeLessThan(liked.score);
    expect(result.components.profile).toBeLessThan(liked.components.profile ?? 0);
    expect(result.reasons.some((r) => r.startsWith('Matches your style'))).toBe(false);
  });

  it('lets prompt words win over the album', () => {
    const ctx = makeContext(list, { profile: withAi(analysis({ styleWords: ['minimalist'], formalityLean: 0 })) });
    const asked = scoreOutfit(smart, constraintsOf({ styleWordIds: ['monochrome'], formality: { min: 2, max: 3 } }), rules, ctx);
    expect(asked.components.profile).toBeUndefined();
  });

  it('leaves scoring unchanged without an analysis', () => {
    const survey = { favoriteColors: ['white'] };
    const plain: StylistProfile = { profile: { ...emptyStyleProfile(NOW), ...survey }, palette: [], ai: null };
    const a = scoreOutfit(casual, constraintsOf(), rules, makeContext(list, { profile: plain }));
    const b = scoreOutfit(casual, constraintsOf(), rules, makeContext(list, { profile: withAi(null, survey) }));
    expect(a).toEqual(b);
    const s1 = suggestOutfits(rules, makeRequest(''), makeContext(list), seeded(5));
    const s2 = suggestOutfits(rules, makeRequest(''), makeContext(list, { profile: null }), seeded(5));
    expect(s1).toEqual(s2);
  });

  it('steers suggestions towards album keywords', () => {
    const ctx = makeContext(list, { profile: withAi(analysis({ keywords: ['loafers'] })) });
    const result = suggestOutfits(rules, makeRequest(''), ctx, seeded(11));
    if (!result.ok) throw new Error(result.message);
    expect(result.suggestions.some((s) => s.itemIds.includes(items.loafers.id))).toBe(true);
  });
});

describe('suggestInMyStyle', () => {
  const { items, list } = fixtureWardrobe();
  const formula = {
    name: 'Relaxed tailoring',
    description: 'Crisp shirt, charcoal trousers, brown loafers',
    pieceKeywords: ['oxford', 'trousers', 'brown loafers'],
    ownedItemIds: [],
  };

  it('builds one look per formula from owned pieces, labelled with the formula', () => {
    const ctx = makeContext(list, { profile: withAi(analysis({ formulas: [formula] })) });
    const result = suggestInMyStyle(rules, ctx, seeded(1));
    if (!result.ok) throw new Error(result.message);
    expect(result.looks).toHaveLength(3);
    const first = result.looks[0];
    expect(first?.title).toBe('Relaxed tailoring');
    expect(first?.reasons[0]).toBe(formula.description);
    expect(first?.itemIds).toEqual(expect.arrayContaining([items.oxford.id, items.trousers.id, items.loafers.id]));
    const ids = new Set(list.map((i) => i.id));
    for (const look of result.looks) expect(look.itemIds.every((id) => ids.has(id))).toBe(true);
    expect(new Set(result.looks.map((l) => setKey(l.itemIds))).size).toBe(result.looks.length);
    expect(result.looks.slice(1).every((l) => l.title === null)).toBe(true);
  });

  it('prefers named owned items and skips deleted ones', () => {
    const named = { ...formula, pieceKeywords: ['trousers'], ownedItemIds: ['deleted-id', items.tee.id] };
    const ctx = makeContext(list, { profile: withAi(analysis({ formulas: [named] })) });
    const result = suggestInMyStyle(rules, ctx, seeded(2));
    if (!result.ok) throw new Error(result.message);
    const look = result.looks[0];
    expect(look?.itemIds).toContain(items.tee.id);
    expect(look?.itemIds).toContain(items.trousers.id);
    expect(look?.itemIds).not.toContain('deleted-id');
  });

  it('is deterministic for a seeded random', () => {
    const ctx = makeContext(list, { profile: withAi(analysis({ formulas: [formula] })) });
    expect(suggestInMyStyle(rules, ctx, seeded(9))).toEqual(suggestInMyStyle(rules, ctx, seeded(9)));
  });

  it('notes formulas nothing matches and falls back to profile looks', () => {
    const odd = { ...formula, name: 'Gala', pieceKeywords: ['tuxedo'] };
    const ctx = makeContext(list, { profile: withAi(analysis({ formulas: [odd] })) });
    const result = suggestInMyStyle(rules, ctx, seeded(3));
    if (!result.ok) throw new Error(result.message);
    expect(result.looks.every((l) => l.title === null)).toBe(true);
    expect(result.looks.length).toBeGreaterThan(0);
    expect(result.notes[0]).toContain('Gala');
  });

  it('works with no formulas (survey only) and with an empty wardrobe', () => {
    const survey = makeContext(list, { profile: withAi(null, { favoriteColors: ['navy'] }) });
    const result = suggestInMyStyle(rules, survey, seeded(4));
    expect(result.ok && result.looks.length).toBe(3);
    const empty = suggestInMyStyle(rules, makeContext([], { profile: withAi(analysis({ formulas: [formula] })) }), seeded(4));
    expect(empty.ok).toBe(false);
  });
});

describe('album shopping list', () => {
  const tee = makeItem({ name: 'White tee', category: 'tops', colors: ['white'] });
  const shoes = makeItem({ name: 'Black boots', category: 'shoes', colors: ['black'] });
  const wardrobe: ClothingItem[] = [tee, shoes];
  const suggestion = (overrides: Partial<AiStyleAnalysis['shoppingList'][number]>) => ({
    name: 'Brown suede loafers',
    category: 'shoes',
    color: 'brown',
    reason: 'Warms up your neutrals.',
    pairsWithItemIds: [tee.id, 'gone'],
    ...overrides,
  });

  it('drops pieces the user now owns and keeps only existing pair items', () => {
    const ai = analysis({
      shoppingList: [
        suggestion({}),
        suggestion({ name: 'Black chelsea boots', color: 'black' }),
        suggestion({ name: 'Linen shirt', category: 'tops', color: 'ivory' }),
        suggestion({ name: 'Scarf', category: 'scarves', color: null }),
      ],
    });
    const list = albumShoppingList(ai, wardrobe, rules);
    expect(list.map((x) => x.suggestion.name)).toEqual(['Brown suede loafers', 'Scarf']);
    expect(list[0]?.pairsWith).toEqual([tee]);
    expect(list[0]?.color).toBe('brown');
    expect(list[1]?.category).toBeNull();
    expect(albumShoppingList(null, wardrobe, rules)).toEqual([]);
  });
});

describe('staples re-ranked for the profile', () => {
  const stapleOf = (id: string, colors: string[], keywords: string[] = []): Staple => ({
    id,
    label: id,
    category: 'tops',
    colors,
    formality: 1,
    styles: [],
    seasons: [],
    keywords,
    why: '',
  });
  const gap = (staple: Staple): GapSuggestion => ({ staple, newOutfits: 3, pairsWith: [], reason: '' });
  const gaps = [
    gap(stapleOf('white-tee', ['white'])),
    gap(stapleOf('grey-hoodie', ['grey'])),
    gap(stapleOf('navy-sweater', ['navy'])),
    gap(stapleOf('linen-shirt', ['cream'], ['linen'])),
  ];
  const ids = (list: readonly GapSuggestion[]) => list.map((g) => g.staple.id);

  it('is unchanged without a profile', () => {
    expect(ids(rerankGapsForProfile(gaps, null))).toEqual(ids(gaps));
  });

  it('moves profile colors and album keywords up and avoided colors down', () => {
    const profile = prepareProfile(withAi(analysis({ keywords: ['linen'], colors: ['cream'] }), { avoidColors: ['white'] }), rules);
    expect(ids(rerankGapsForProfile(gaps, profile))).toEqual(['grey-hoodie', 'linen-shirt', 'navy-sweater', 'white-tee']);
    const likesNavy = prepareProfile(withAi(null, { favoriteColors: ['navy'] }), rules);
    expect(ids(rerankGapsForProfile(gaps, likesNavy))).toEqual(['white-tee', 'navy-sweater', 'grey-hoodie', 'linen-shirt']);
  });
});

describe('plan my week with a style album', () => {
  it('leans planned days to album keywords', () => {
    const { items, list } = fixtureWardrobe();
    const days = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'].map((date) => ({ date, prompt: '' }));
    const count = (profile: StylistProfile | null, seed: number) => {
      const result = planWeek(rules, days, makeContext(list, { profile }), { random: seeded(seed) });
      if (!result.ok) throw new Error(result.message);
      return result.days.filter((d) => d.itemIds.includes(items.loafers.id)).length;
    };
    const album = withAi(analysis({ keywords: ['loafers'] }));
    let withAlbum = 0;
    let without = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      withAlbum += count(album, seed);
      without += count(null, seed);
    }
    expect(withAlbum).toBeGreaterThan(without);
  });
});
