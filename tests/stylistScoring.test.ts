import { describe, expect, it } from 'vitest';
import { colorHarmony, itemFormality, leatherMatch, prepareScoring, scoreOutfit } from '../src/core/stylist/scoring';
import type { ClothingItem } from '../src/core/models/clothing';
import { outfitFeedbackPrompt } from '../src/core/stylist/feedbackSignals';
import type { StylistFeedback } from '../src/core/stylist/types';
import { makeItem } from './fixtures';
import { constraintsOf, fixtureRules, fixtureWardrobe, makeContext } from './stylistFixtures';

const rules = fixtureRules();

describe('itemFormality', () => {
  it('prefers keywords over styles over category', () => {
    expect(itemFormality(makeItem({ name: 'Grey hoodie', styles: ['smart'] }), rules)).toBe(0);
    expect(itemFormality(makeItem({ name: 'Plain top', styles: ['formal'] }), rules)).toBe(3);
    expect(itemFormality(makeItem({ name: 'Plain top', category: 'bottoms' }), rules)).toBe(1);
    expect(itemFormality(makeItem({ name: 'Thing', category: 'accessories' }), rules)).toBe(1);
  });

  it('uses the longest matching keyword', () => {
    expect(itemFormality(makeItem({ name: 'White dress shirt' }), rules)).toBe(2);
  });

  it('folds plurals in tags', () => {
    expect(itemFormality(makeItem({ name: 'Shoes', tags: ['loafers'] }), rules)).toBe(2);
  });
});

describe('colorHarmony', () => {
  it('only calls a look tonal when at least two pieces share the color', () => {
    const single = colorHarmony([makeItem({ colors: ['blue'] }), makeItem({ colors: [] })], rules, 2);
    expect(single.monochrome).toBe(false);
    expect(single.reason ?? '').not.toMatch(/tonal/);
    const tonal = colorHarmony([makeItem({ colors: ['blue'] }), makeItem({ colors: ['blue'] })], rules, 2);
    expect(tonal.monochrome).toBe(true);
    expect(tonal.reason ?? '').toMatch(/tonal/);
  });

  it('rates neutrals higher than clashing accents', () => {
    const neutral = colorHarmony([makeItem({ colors: ['navy'] }), makeItem({ colors: ['cream'] })], rules, 2);
    const clash = colorHarmony([makeItem({ colors: ['red'] }), makeItem({ colors: ['green'] })], rules, 2);
    expect(neutral.score).toBeGreaterThan(clash.score);
    expect(neutral.reason).toBe('Navy and cream keep it to an easy neutral palette');
    expect(clash.relation).toBe('clashing');
    expect(clash.reason).toBeNull();
  });

  it('avoidPairs override complementary hue math', () => {
    const r = colorHarmony([makeItem({ colors: ['red'] }), makeItem({ colors: ['green'] })], rules, 2);
    expect(r.score).toBeLessThan(0.5);
  });

  it('rewards analogous and good pairs, penalises too many accents', () => {
    const analogous = colorHarmony([makeItem({ colors: ['blue'] }), makeItem({ colors: ['light blue'] })], rules, 2);
    expect(analogous.score).toBeGreaterThanOrEqual(0.9);
    const classic = colorHarmony([makeItem({ colors: ['navy'] }), makeItem({ colors: ['burgundy'] })], rules, 2);
    expect(classic.reason).toBe('Navy and burgundy are a classic pairing');
    const busy = colorHarmony(
      [makeItem({ colors: ['red'] }), makeItem({ colors: ['yellow'] }), makeItem({ colors: ['purple'] })],
      rules,
      2,
    );
    expect(busy.relation).toBe('busy');
    expect(busy.score).toBeLessThan(analogous.score);
  });

  it('detects monochrome palettes', () => {
    expect(colorHarmony([makeItem({ colors: ['black'] }), makeItem({ colors: ['grey'] })], rules, 2).monochrome).toBe(true);
    expect(colorHarmony([makeItem({ colors: ['navy'] }), makeItem({ colors: ['brown'] })], rules, 2).monochrome).toBe(false);
  });
});

describe('leatherMatch', () => {
  it('matches belt and shoes through color aliases', () => {
    const { items, list } = fixtureWardrobe();
    const prepared = prepareScoring(makeContext(list), rules);
    expect(leatherMatch([items.belt, items.loafers], rules, prepared)).toEqual({ match: true, reason: 'Brown belt matches brown shoes' });
    const blackShoes = makeItem({ category: 'shoes', colors: ['black'] });
    expect(leatherMatch([items.belt, blackShoes], rules, prepared)?.match).toBe(false);
  });
});

describe('scoreOutfit', () => {
  const { items, list } = fixtureWardrobe();
  const dinner = constraintsOf({ occasionId: 'dinner', formality: { min: 2, max: 3 } });

  it('scores formality fit for the occasion', () => {
    const ctx = makeContext(list);
    const smart = scoreOutfit([items.oxford, items.trousers, items.loafers], dinner, rules, ctx);
    const lounge = scoreOutfit([items.hoodie, items.jeans, items.sneakers], dinner, rules, ctx);
    expect(smart.score).toBeGreaterThan(lounge.score);
    expect(smart.reasons).toContain('Smart-casual pieces suit dinner');
    expect(smart.reasons.length).toBeLessThanOrEqual(3);
    expect(smart.score).toBeGreaterThanOrEqual(0);
    expect(smart.score).toBeLessThanOrEqual(1);
  });

  it('feedback raises liked and lowers disliked looks', () => {
    const look = [items.tee, items.jeans, items.sneakers];
    const ids = look.map((i) => i.id);
    const base = scoreOutfit(look, constraintsOf(), rules, makeContext(list)).score;
    const fb = (rating: 'up' | 'down') => [{ id: 'f', itemIds: ids, rating, prompt: '', createdAt: '' }];
    const neutralCtx = makeContext(list, { feedback: [{ id: 'x', itemIds: [items.coat.id], rating: 'up', prompt: '', createdAt: '' }] });
    const neutral = scoreOutfit(look, constraintsOf(), rules, neutralCtx).score;
    const up = scoreOutfit(look, constraintsOf(), rules, makeContext(list, { feedback: fb('up') }));
    const down = scoreOutfit(look, constraintsOf(), rules, makeContext(list, { feedback: fb('down') })).score;
    expect(up.score).toBeGreaterThan(neutral);
    expect(down).toBeLessThan(neutral);
    expect(up.reasons).toContain('Builds on looks you liked');
    expect(base).toBeGreaterThan(0);
  });

  it('saved outfits mildly boost pairs worn together', () => {
    const look = [items.tee, items.jeans, items.sneakers];
    const saved = [{ id: 'o', name: 'x', itemIds: [items.tee.id, items.jeans.id], tags: [], notes: '', createdAt: '', updatedAt: '' }];
    const other = [{ id: 'o', name: 'x', itemIds: [items.coat.id, items.cap.id], tags: [], notes: '', createdAt: '', updatedAt: '' }];
    const withPair = scoreOutfit(look, constraintsOf(), rules, makeContext(list, { savedOutfits: saved })).score;
    const without = scoreOutfit(look, constraintsOf(), rules, makeContext(list, { savedOutfits: other })).score;
    expect(withPair).toBeGreaterThan(without);
  });

  it('penalises recently suggested sets', () => {
    const look = [items.tee, items.jeans, items.sneakers];
    const recent = [[items.oxford.id, items.trousers.id]];
    const fresh = scoreOutfit(look, constraintsOf(), rules, makeContext(list, { recent })).score;
    const repeat = scoreOutfit(look, constraintsOf(), rules, makeContext(list, { recent: [look.map((i) => i.id)] })).score;
    expect(repeat).toBeLessThan(fresh);
  });

  it('season fit prefers layers in winter', () => {
    const winter = constraintsOf({ seasons: ['winter'] });
    const ctx = makeContext(list);
    const layered = scoreOutfit([items.tee, items.sweater, items.coat, items.jeans], winter, rules, ctx);
    const bare = scoreOutfit([items.tee, items.shorts], winter, rules, ctx);
    expect(layered.components.seasonFit ?? 0).toBeGreaterThan(bare.components.seasonFit ?? 0);
  });

  describe('learning from ratings', () => {
    const NOW = Date.parse('2026-12-24T00:00:00Z');
    const at = (daysAgo: number) => new Date(NOW - daysAgo * 24 * 60 * 60 * 1000).toISOString();
    type Rating = 'up' | 'down';
    const tried = (outfitId: string, ids: string[], rating: Rating, daysAgo = 0) => ({
      id: `t-${outfitId}-${rating}`,
      itemIds: ids,
      rating,
      prompt: outfitFeedbackPrompt(outfitId),
      createdAt: at(daysAgo),
    });
    const suggestion = (ids: string[], rating: Rating, daysAgo = 0) => ({
      id: `s-${rating}`,
      itemIds: ids,
      rating,
      prompt: 'anything',
      createdAt: at(daysAgo),
    });
    const score = (look: ClothingItem[], feedback: StylistFeedback[], wardrobe = list) => {
      const ctx = makeContext(wardrobe, { feedback });
      return scoreOutfit(look, constraintsOf(), rules, ctx, prepareScoring(ctx, rules, { now: NOW }));
    };

    // A never-rated look in the same palette and style as the smart look below.
    const blueShirt = makeItem({ name: 'Blue shirt', category: 'tops', colors: ['light blue'], styles: ['smart'] });
    const greyChinos = makeItem({ name: 'Grey chinos', category: 'bottoms', colors: ['grey'], styles: ['smart'] });
    const brownShoes = makeItem({ name: 'Brown shoes', category: 'shoes', colors: ['brown'], styles: ['smart'] });
    const wardrobe = [...list, blueShirt, greyChinos, brownShoes];
    const smart = [items.oxford, items.trousers, items.loafers];
    const similar = [blueShirt, greyChinos, brownShoes];
    const casual = [items.tee, items.jeans, items.sneakers];
    const smartIds = smart.map((i) => i.id);

    it('a liked palette and style boosts unseen but similar looks', () => {
      const liked = score(similar, [tried('o1', smartIds, 'up')], wardrobe);
      const disliked = score(similar, [tried('o1', smartIds, 'down')], wardrobe);
      const unrelated = score(casual, [tried('o1', smartIds, 'up')], wardrobe);
      expect(liked.components.feedback ?? 0).toBeGreaterThan(0.6);
      expect(disliked.components.feedback ?? 1).toBeLessThan(0.4);
      expect(unrelated.components.feedback).toBeCloseTo(0.5);
      expect(liked.score).toBeGreaterThan(disliked.score);
      expect(liked.reasons).toContain("Uses colors you've rated highly");
      expect(liked.reasons.filter((r) => /liked|rated/.test(r))).toHaveLength(1);
    });

    it('strongly penalises a disliked look and near copies of it', () => {
      const none = score(smart, []).score;
      const exact = score(smart, [tried('o1', smartIds, 'down')]);
      const nearCopy = score([...smart, items.belt], [tried('o1', smartIds, 'down')]);
      expect(exact.score).toBeLessThan(none * 0.5);
      expect(nearCopy.score).toBeLessThan(score([...smart, items.belt], []).score * 0.6);
      expect(exact.reasons.some((r) => /liked|rated/.test(r))).toBe(false);
    });

    it('tried-outfit ratings outweigh suggestion ratings', () => {
      const triedUp = score(smart, [tried('o1', smartIds, 'up'), suggestion(smartIds, 'down')]);
      const triedDown = score(smart, [tried('o1', smartIds, 'down'), suggestion(smartIds, 'up')]);
      expect(triedUp.components.feedback ?? 0).toBeGreaterThan(0.5);
      expect(triedDown.components.feedback ?? 1).toBeLessThan(0.5);
      expect(triedUp.score).toBeGreaterThan(triedDown.score);
    });

    it('older ratings count for less', () => {
      const fresh = score(similar, [tried('o1', smartIds, 'up', 0)], wardrobe).components.feedback ?? 0;
      const old = score(similar, [tried('o1', smartIds, 'up', 365)], wardrobe).components.feedback ?? 0;
      expect(fresh).toBeGreaterThan(old);
      expect(old).toBeGreaterThan(0.5);
    });
  });
});
