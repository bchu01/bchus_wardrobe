import { describe, expect, it } from 'vitest';
import type { ClothingItem } from '../src/core/models/clothing';
import { slotForItem } from '../src/core/models/outfit';
import { colorClash, generateOutfit, MAX_ATTEMPTS, type GenerateResult } from '../src/core/services/outfitGenerator';
import { makeItem } from './fixtures';

/** Small deterministic PRNG (mulberry32) so "random" tests are reproducible. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Always 0: every chance roll succeeds and every pick takes the first candidate. */
const always = () => 0;
/** Just under 1: every chance roll fails and every pick takes the last candidate. */
const never = () => 0.999;

function okItems(result: GenerateResult): ClothingItem[] {
  if (!result.ok) throw new Error(`Expected ok result, got ${result.reason}`);
  return result.items;
}

function fullWardrobe() {
  return {
    tee: makeItem({ category: 'tops', name: 'Tee' }),
    shirt: makeItem({ category: 'tops', name: 'Shirt' }),
    sweater: makeItem({ category: 'tops', layer: 'mid', name: 'Sweater' }),
    coat: makeItem({ category: 'outerwear', name: 'Coat' }),
    jeans: makeItem({ category: 'bottoms', name: 'Jeans' }),
    chinos: makeItem({ category: 'bottoms', name: 'Chinos' }),
    sneakers: makeItem({ category: 'shoes', name: 'Sneakers' }),
    cap: makeItem({ category: 'hats', name: 'Cap' }),
    belt: makeItem({ category: 'belts', name: 'Belt' }),
    watch: makeItem({ category: 'accessories', name: 'Watch' }),
    scarf: makeItem({ category: 'accessories', name: 'Scarf' }),
    odd: makeItem({ category: 'other', name: 'Odd thing' }),
  };
}

describe('generateOutfit — core rules', () => {
  it('always builds a top + bottoms and includes shoes when owned', () => {
    const w = fullWardrobe();
    const wardrobe = Object.values(w);
    for (let seed = 1; seed <= 50; seed += 1) {
      const items = okItems(generateOutfit(wardrobe, {}, seeded(seed)));
      expect(items.filter((i) => slotForItem(i) === 'base')).toHaveLength(1);
      expect(items.filter((i) => i.category === 'bottoms')).toHaveLength(1);
      expect(items).toContain(w.sneakers);
    }
  });

  it('never uses two items from the same slot and never picks "other" on its own', () => {
    const wardrobe = Object.values(fullWardrobe());
    for (let seed = 1; seed <= 100; seed += 1) {
      const items = okItems(generateOutfit(wardrobe, {}, seeded(seed)));
      const slots = items.map(slotForItem);
      expect(new Set(slots).size).toBe(slots.length);
      expect(slots).not.toContain('other');
    }
  });

  it('adds every optional piece when every roll succeeds, in slot order', () => {
    const w = fullWardrobe();
    const items = okItems(generateOutfit(Object.values(w), {}, always));
    expect(items.map((i) => i.name)).toEqual(['Cap', 'Coat', 'Sweater', 'Tee', 'Belt', 'Jeans', 'Sneakers', 'Watch']);
  });

  it('adds only the core pieces and shoes when every roll fails', () => {
    const w = fullWardrobe();
    const items = okItems(generateOutfit(Object.values(w), {}, never));
    expect(items.map((i) => i.name)).toEqual(['Shirt', 'Chinos', 'Sneakers']);
  });

  it('prefers a base-layer top, falling back to any top', () => {
    const sweater = makeItem({ category: 'tops', layer: 'mid' });
    const tee = makeItem({ category: 'tops' });
    const jeans = makeItem({ category: 'bottoms' });
    for (let seed = 1; seed <= 20; seed += 1) {
      expect(okItems(generateOutfit([sweater, tee, jeans], {}, seeded(seed)))).toContain(tee);
    }
    expect(okItems(generateOutfit([sweater, jeans], {}, never))).toEqual([sweater, jeans]);
  });

  it('only uses items from the given wardrobe', () => {
    const wardrobe = Object.values(fullWardrobe());
    const ids = new Set(wardrobe.map((i) => i.id));
    for (let seed = 1; seed <= 30; seed += 1) {
      for (const item of okItems(generateOutfit(wardrobe, { lockedIds: ['not-owned'] }, seeded(seed)))) {
        expect(ids.has(item.id)).toBe(true);
      }
    }
  });

  it('is deterministic for the same random source', () => {
    const wardrobe = Object.values(fullWardrobe());
    expect(generateOutfit(wardrobe, {}, seeded(7))).toEqual(generateOutfit(wardrobe, {}, seeded(7)));
  });
});

describe('generateOutfit — seasons and layering', () => {
  function countOuter(seasons: ('summer' | 'winter')[]) {
    const tee = makeItem({ category: 'tops' });
    const jeans = makeItem({ category: 'bottoms' });
    const coat = makeItem({ category: 'outerwear' });
    const random = seeded(42);
    let outer = 0;
    for (let i = 0; i < 400; i += 1) {
      if (okItems(generateOutfit([tee, jeans, coat], { seasons }, random)).includes(coat)) outer += 1;
    }
    return outer;
  }

  it('adds an outer layer more often for winter than for summer', () => {
    const winter = countOuter(['winter']);
    const summer = countOuter(['summer']);
    expect(winter).toBeGreaterThan(400 * 0.6);
    expect(summer).toBeLessThan(400 * 0.2);
  });
});

describe('generateOutfit — filters', () => {
  it('keeps items that match the season/style filters or have no values for that facet', () => {
    const summerTee = makeItem({ category: 'tops', seasons: ['summer'] });
    const winterKnit = makeItem({ category: 'tops', seasons: ['winter'] });
    const anyJeans = makeItem({ category: 'bottoms' });
    const formalTrousers = makeItem({ category: 'bottoms', styles: ['formal'] });
    const casualShorts = makeItem({ category: 'bottoms', styles: ['casual'], seasons: ['summer'] });
    const wardrobe = [summerTee, winterKnit, anyJeans, formalTrousers, casualShorts];
    for (let seed = 1; seed <= 40; seed += 1) {
      const items = okItems(generateOutfit(wardrobe, { seasons: ['summer'], styles: ['casual'] }, seeded(seed)));
      expect(items).toContain(summerTee);
      expect(items).not.toContain(winterKnit);
      expect(items).not.toContain(formalTrousers);
    }
  });

  it('never uses excluded items', () => {
    const tee = makeItem({ category: 'tops' });
    const shirt = makeItem({ category: 'tops' });
    const jeans = makeItem({ category: 'bottoms' });
    for (let seed = 1; seed <= 20; seed += 1) {
      expect(okItems(generateOutfit([tee, shirt, jeans], { excludeIds: [tee.id] }, seeded(seed)))).not.toContain(tee);
    }
  });

  it('reports nothing-matches-filters when the filters rule out every top and bottoms', () => {
    const tee = makeItem({ category: 'tops', seasons: ['summer'] });
    const jeans = makeItem({ category: 'bottoms', seasons: ['summer'] });
    expect(generateOutfit([tee, jeans], { seasons: ['winter'] }, always)).toEqual({
      ok: false,
      reason: 'nothing-matches-filters',
    });
  });
});

describe('generateOutfit — locked pieces', () => {
  it('always includes locked items, which take their slot', () => {
    const w = fullWardrobe();
    for (let seed = 1; seed <= 40; seed += 1) {
      const items = okItems(generateOutfit(Object.values(w), { lockedIds: [w.shirt.id, w.scarf.id] }, seeded(seed)));
      expect(items).toContain(w.shirt);
      expect(items).not.toContain(w.tee);
      expect(items).toContain(w.scarf);
      expect(items).not.toContain(w.watch);
    }
  });

  it('keeps a locked item even if it is excluded or outside the filters', () => {
    const tee = makeItem({ category: 'tops', seasons: ['winter'] });
    const jeans = makeItem({ category: 'bottoms' });
    const items = okItems(generateOutfit([tee, jeans], { lockedIds: [tee.id], excludeIds: [tee.id], seasons: ['summer'] }, never));
    expect(items).toEqual([tee, jeans]);
  });

  it('lets a locked "other" item be part of the look', () => {
    const w = fullWardrobe();
    expect(okItems(generateOutfit(Object.values(w), { lockedIds: [w.odd.id] }, never))).toContain(w.odd);
  });
});

describe('generateOutfit — repeats', () => {
  it('avoids repeating a recent result when another combination exists', () => {
    const tee = makeItem({ category: 'tops' });
    const shirt = makeItem({ category: 'tops' });
    const jeans = makeItem({ category: 'bottoms' });
    const recent = [[tee.id, jeans.id]];
    for (let seed = 1; seed <= 30; seed += 1) {
      const result = generateOutfit([tee, shirt, jeans], { recent }, seeded(seed));
      expect(okItems(result)).toEqual([shirt, jeans]);
      expect(result.ok && result.repeated).toBe(false);
    }
  });

  it('keeps retrying with fresh rolls instead of returning the first repeat', () => {
    const tee = makeItem({ category: 'tops' });
    const shirt = makeItem({ category: 'tops' });
    const jeans = makeItem({ category: 'bottoms' });
    let calls = 0;
    // Early rolls all pick the tee (a repeat); later rolls pick the shirt.
    const random = () => (calls++ < 7 ? 0 : 0.9);
    const result = generateOutfit([tee, shirt, jeans], { recent: [[tee.id, jeans.id]] }, random);
    expect(okItems(result)).toEqual([shirt, jeans]);
    expect(result.ok && result.repeated).toBe(false);
  });

  it('falls back to a repeat for a wardrobe with only one possible look', () => {
    const tee = makeItem({ category: 'tops' });
    const jeans = makeItem({ category: 'bottoms' });
    const result = generateOutfit([tee, jeans], { recent: [[jeans.id, tee.id]] }, seeded(3));
    expect(okItems(result)).toEqual([tee, jeans]);
    expect(result.ok && result.repeated).toBe(true);
  });

  it('gives up after a bounded number of attempts', () => {
    const tee = makeItem({ category: 'tops' });
    const jeans = makeItem({ category: 'bottoms' });
    let calls = 0;
    const counting = () => {
      calls += 1;
      return 0.5;
    };
    generateOutfit([tee, jeans], { recent: [[tee.id, jeans.id]] }, counting);
    // A handful of rolls per attempt, never unbounded.
    expect(calls).toBeLessThanOrEqual(MAX_ATTEMPTS * 10);
  });
});

describe('generateOutfit — color harmony', () => {
  it('counts only non-neutral colors beyond two as a clash', () => {
    const red = makeItem({ colors: ['red'] });
    const green = makeItem({ colors: ['green'] });
    const yellow = makeItem({ colors: ['yellow', 'black'] });
    const plain = makeItem({ colors: [] });
    const navy = makeItem({ colors: ['Navy'] });
    expect(colorClash([red, green, plain, navy])).toBe(0);
    expect(colorClash([red, green, yellow])).toBe(1);
  });

  it('prefers a harmonious combination over a clashing one', () => {
    const redTop = makeItem({ category: 'tops', colors: ['red'] });
    const greenTop = makeItem({ category: 'tops', colors: ['green'] });
    const yellowBottoms = makeItem({ category: 'bottoms', colors: ['yellow'] });
    const purpleShoes = makeItem({ category: 'shoes', colors: ['purple'] });
    const blackShoes = makeItem({ category: 'shoes', colors: ['black'] });
    const wardrobe = [redTop, greenTop, yellowBottoms, purpleShoes, blackShoes];
    for (let seed = 1; seed <= 40; seed += 1) {
      const items = okItems(generateOutfit(wardrobe, {}, seeded(seed)));
      expect(colorClash(items)).toBe(0);
      expect(items).toContain(blackShoes);
    }
  });

  it('accepts a clashing look when nothing else is possible', () => {
    const top = makeItem({ category: 'tops', colors: ['red'] });
    const bottoms = makeItem({ category: 'bottoms', colors: ['green'] });
    const shoes = makeItem({ category: 'shoes', colors: ['yellow'] });
    expect(okItems(generateOutfit([top, bottoms, shoes], {}, seeded(1)))).toEqual([top, bottoms, shoes]);
  });
});

describe('generateOutfit — small and incomplete wardrobes', () => {
  it('reports an empty wardrobe', () => {
    expect(generateOutfit([], {}, always)).toEqual({ ok: false, reason: 'empty-wardrobe' });
  });

  it('reports when there are no tops or bottoms at all', () => {
    const shoes = makeItem({ category: 'shoes' });
    const hat = makeItem({ category: 'hats' });
    expect(generateOutfit([shoes, hat], {}, always)).toEqual({ ok: false, reason: 'no-tops-or-bottoms' });
  });

  it('allows a top-only look and says bottoms are not owned', () => {
    const tee = makeItem({ category: 'tops' });
    const shoes = makeItem({ category: 'shoes' });
    const belt = makeItem({ category: 'belts' });
    const result = generateOutfit([tee, shoes, belt], {}, always);
    expect(okItems(result)).toEqual([tee, shoes]); // no belt without bottoms
    expect(result.ok && result.missing).toEqual([{ category: 'bottoms', cause: 'not-owned' }]);
  });

  it('allows a bottoms-only look and says tops were filtered out', () => {
    const tee = makeItem({ category: 'tops', styles: ['formal'] });
    const jeans = makeItem({ category: 'bottoms' });
    const result = generateOutfit([tee, jeans], { styles: ['casual'] }, always);
    expect(okItems(result)).toEqual([jeans]);
    expect(result.ok && result.missing).toEqual([{ category: 'tops', cause: 'filtered' }]);
  });

  it('keeps locked pieces even when no top or bottoms is available', () => {
    const shoes = makeItem({ category: 'shoes' });
    const result = generateOutfit([shoes], { lockedIds: [shoes.id] }, always);
    expect(okItems(result)).toEqual([shoes]);
    expect(result.ok && result.missing.map((m) => m.category)).toEqual(['tops', 'bottoms']);
  });
});
