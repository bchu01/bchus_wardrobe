import { describe, expect, it } from 'vitest';
import type { ClothingItem } from '../src/core/models/clothing';
import { DEFAULT_RULES } from '../src/core/stylist/rules';
import { outfitFeedbackPrompt } from '../src/core/stylist/feedbackSignals';
import { createRulesStylist, suggestOutfits } from '../src/core/stylist/rulesStylist';
import type { StylistResult, Suggestion } from '../src/core/stylist/types';
import { makeItem } from './fixtures';
import { fixtureRules, fixtureWardrobe, makeContext, makeRequest, seeded } from './stylistFixtures';

const rules = fixtureRules();

function okSuggestions(result: StylistResult): Suggestion[] {
  if (!result.ok) throw new Error(`Expected ok result, got ${result.reason}: ${result.message}`);
  return result.suggestions;
}

describe('rules stylist', () => {
  const { items, list } = fixtureWardrobe();
  const ids = new Set(list.map((i) => i.id));

  it('has a stable id and label', () => {
    const stylist = createRulesStylist(rules);
    expect(stylist.id).toBe('rules');
    expect(stylist.label).toBe('Offline stylist');
  });

  it('only returns real wardrobe ids, highest score first', async () => {
    const result = await createRulesStylist(rules).suggest(makeRequest('suggest a dinner outfit'), makeContext(list), seeded(1));
    const suggestions = okSuggestions(result);
    expect(suggestions.length).toBe(3);
    for (const s of suggestions) {
      expect(s.itemIds.every((id) => ids.has(id))).toBe(true);
      expect(new Set(s.itemIds).size).toBe(s.itemIds.length);
      expect(s.reasons.length).toBeLessThanOrEqual(3);
    }
    const scores = suggestions.map((s) => s.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it('dinner prefers smart pieces over a hoodie', () => {
    const top = okSuggestions(suggestOutfits(rules, makeRequest('dinner'), makeContext(list), seeded(2)))[0];
    expect(top?.itemIds).toContain(items.trousers.id);
    expect(top?.itemIds).not.toContain(items.hoodie.id);
    expect(top?.itemIds).not.toContain(items.sneakers.id);
  });

  it('is deterministic with a seeded random source', () => {
    const a = suggestOutfits(rules, makeRequest('casual look'), makeContext(list), seeded(7));
    const b = suggestOutfits(rules, makeRequest('casual look'), makeContext(list), seeded(7));
    expect(a).toEqual(b);
  });

  it('returns distinct suggestions', () => {
    const suggestions = okSuggestions(suggestOutfits(rules, makeRequest('', { count: 5 }), makeContext(list), seeded(3)));
    const keys = suggestions.map((s) => [...s.itemIds].sort().join(','));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('always includes anchors, even when they break the request', () => {
    const request = makeRequest('dinner', { anchorItemIds: [items.hoodie.id] });
    const result = suggestOutfits(rules, request, makeContext(list), seeded(4));
    for (const s of okSuggestions(result)) expect(s.itemIds).toContain(items.hoodie.id);
    expect(okSuggestions(result)[0]?.reasons[0]).toBe('Built around your grey hoodie');
  });

  it('includes an item of the anchor category ("style these pants")', () => {
    for (const s of okSuggestions(suggestOutfits(rules, makeRequest('style these pants'), makeContext(list), seeded(5)))) {
      expect(s.itemIds.some((id) => [items.jeans.id, items.trousers.id, items.shorts.id].includes(id))).toBe(true);
    }
  });

  it('respects excluded items, avoided colors and excluded categories', () => {
    const request = makeRequest('no white, without a jacket', { excludeItemIds: [items.jeans.id], count: 5 });
    const result = suggestOutfits(rules, request, makeContext(list), seeded(6));
    for (const s of okSuggestions(result)) {
      expect(s.itemIds).not.toContain(items.jeans.id);
      expect(s.itemIds).not.toContain(items.coat.id);
      expect(s.itemIds).not.toContain(items.tee.id);
      expect(s.itemIds).not.toContain(items.sneakers.id);
    }
  });

  it('replaces a single piece, keeping the rest', () => {
    const look = [items.oxford.id, items.trousers.id, items.loafers.id];
    const request = makeRequest('', { lockedItemIds: [items.oxford.id, items.trousers.id], excludeItemIds: [items.loafers.id], count: 2 });
    const suggestions = okSuggestions(suggestOutfits(rules, request, makeContext(list, { recent: [look] }), seeded(8)));
    expect(suggestions.length).toBe(2);
    for (const s of suggestions) {
      expect(s.itemIds).toHaveLength(3);
      expect(s.itemIds).toContain(items.oxford.id);
      expect(s.itemIds).toContain(items.trousers.id);
      expect(s.itemIds).not.toContain(items.loafers.id);
      expect(s.itemIds.some((id) => [items.sneakers.id, items.boots.id].includes(id))).toBe(true);
    }
  });

  it('reports an empty wardrobe', () => {
    const result = suggestOutfits(rules, makeRequest('dinner'), makeContext([]), seeded(1));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('empty-wardrobe');
  });

  it('reports nothing-matches with a helpful message', () => {
    const wardrobe = [makeItem({ category: 'tops', colors: ['black'] }), makeItem({ category: 'bottoms', colors: ['black'] })];
    const result = suggestOutfits(rules, makeRequest('no black'), makeContext(wardrobe), seeded(1));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('nothing-matches');
      expect(result.message).toMatch(/tops or bottoms/);
    }
    const onlyShoes = suggestOutfits(rules, makeRequest(''), makeContext([makeItem({ category: 'shoes' })]), seeded(1));
    expect(onlyShoes.ok).toBe(false);
  });

  it('caps pieces for minimalist looks', () => {
    for (const s of okSuggestions(suggestOutfits(rules, makeRequest('minimalist look'), makeContext(list), seeded(9)))) {
      expect(s.itemIds.length).toBeLessThanOrEqual(4);
    }
  });

  it('adds notes for missing shoes and ignored words', () => {
    const noShoes = list.filter((i) => i.category !== 'shoes');
    const result = suggestOutfits(rules, makeRequest('quirky dinner'), makeContext(noShoes), seeded(10));
    if (!result.ok) throw new Error(result.message);
    expect(result.notes).toContain('No shoes in your wardrobe yet.');
    expect(result.notes).toContain('Ignored: quirky');
  });

  it('relaxes the season filter when a needed category has nothing in season', () => {
    const result = suggestOutfits(rules, makeRequest('summer'), makeContext(list), seeded(11));
    if (!result.ok) throw new Error(result.message);
    expect(result.notes.some((n) => n.includes('relaxed the season filter'))).toBe(false);
    const winterOnlyBottoms = [items.tee, makeItem({ category: 'bottoms', seasons: ['winter'] })];
    const relaxed = suggestOutfits(rules, makeRequest('beach day'), makeContext(winterOnlyBottoms), seeded(11));
    if (!relaxed.ok) throw new Error(relaxed.message);
    expect(relaxed.notes.some((n) => n.includes('relaxed the season filter'))).toBe(true);
  });

  it('is fast for a 300-item wardrobe', () => {
    const random = seeded(12);
    const categories = ['tops', 'bottoms', 'shoes', 'outerwear', 'belts', 'hats', 'accessories'] as const;
    const colors = ['black', 'white', 'navy', 'red', 'green', 'blue', 'brown', 'grey'];
    const big: ClothingItem[] = Array.from({ length: 300 }, (_, i) =>
      makeItem({
        category: categories[i % categories.length],
        colors: [colors[Math.floor(random() * colors.length)] ?? 'black'],
        styles: [random() < 0.5 ? 'casual' : 'smart'],
      }),
    );
    const start = performance.now();
    const result = suggestOutfits(rules, makeRequest('dinner no green'), makeContext(big), seeded(13));
    const elapsed = performance.now() - start;
    expect(okSuggestions(result).length).toBe(3);
    expect(elapsed).toBeLessThan(100);
  });

  it('works with the real DEFAULT_RULES (smoke test)', async () => {
    const stylist = createRulesStylist(DEFAULT_RULES);
    for (const prompt of ['dinner', 'minimalist look no black', 'something for a cold hike', 'style these pants', '']) {
      const result = await stylist.suggest(makeRequest(prompt), makeContext(list), seeded(14));
      for (const s of okSuggestions(result)) expect(s.itemIds.every((id) => ids.has(id))).toBe(true);
    }
  });

  it('avoids a look the user tried and disliked', () => {
    const request = makeRequest('dinner');
    const before = okSuggestions(suggestOutfits(rules, request, makeContext(list), seeded(5)));
    const top = before[0];
    if (!top) throw new Error('Expected a suggestion');
    const disliked = new Set(top.itemIds);
    const feedback = [
      { id: 'f', itemIds: top.itemIds, rating: 'down' as const, prompt: outfitFeedbackPrompt('o1'), createdAt: new Date().toISOString() },
    ];
    const after = okSuggestions(suggestOutfits(rules, request, makeContext(list, { feedback }), seeded(5)));
    for (const s of after) {
      const shared = s.itemIds.filter((id) => disliked.has(id)).length;
      const union = new Set([...s.itemIds, ...disliked]).size;
      expect(shared / union).toBeLessThan(0.75);
    }
  });
});
