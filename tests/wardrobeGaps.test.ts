import { describe, expect, it } from 'vitest';
import { CATEGORIES, type ClothingItem } from '../src/core/models/clothing';
import { findWardrobeGaps } from '../src/core/services/wardrobeGaps';
import { DEFAULT_RULES } from '../src/core/stylist/rules';
import { DEFAULT_STAPLES, InvalidStaplesError, parseStaples, type StapleCatalog } from '../src/core/stylist/rules/staples';
import rawStaples from '../src/core/stylist/rules/staples.json';
import { first, makeItem } from './fixtures';

function staple(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: 'test-staple',
    label: 'Test staple',
    category: 'tops',
    colors: ['white'],
    formality: 1,
    styles: [],
    seasons: [],
    keywords: ['teststaple'],
    why: 'For tests.',
    ...overrides,
  };
}

function catalog(staples: Record<string, unknown>[], addOnWeight = 0.3): StapleCatalog {
  return parseStaples({ version: 1, updated: '2026-12-24', addOnWeight, staples });
}

function copy(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(rawStaples)) as Record<string, unknown>;
}

function expectInvalid(value: unknown, pathPart: string): void {
  let caught: unknown;
  try {
    parseStaples(value);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(InvalidStaplesError);
  expect((caught as InvalidStaplesError).message).toContain(pathPart);
}

const ids = (items: readonly ClothingItem[]) => items.map((i) => i.id);

describe('staples catalog', () => {
  it('loads the bundled staples with canonical colors', () => {
    expect(DEFAULT_STAPLES.staples.length).toBeGreaterThanOrEqual(25);
    for (const s of DEFAULT_STAPLES.staples) {
      for (const c of s.colors) expect(DEFAULT_RULES.colors.some((p) => p.name === c)).toBe(true);
    }
  });

  it('folds color aliases to canonical names', () => {
    expect(first(catalog([staple({ colors: ['gray'] })]).staples).colors).toEqual(['grey']);
  });

  it('rejects unknown colors, categories, fields and duplicate ids', () => {
    const badColor = copy();
    (badColor.staples as Record<string, unknown>[])[0] = staple({ colors: ['glitter'] });
    expectInvalid(badColor, 'staples.staples[0].colors[0]');

    const badCategory = copy();
    (badCategory.staples as Record<string, unknown>[])[1] = staple({ category: 'socks' });
    expectInvalid(badCategory, 'staples.staples[1].category');

    const extra = copy();
    (extra.staples as Record<string, unknown>[])[0] = staple({ price: 10 });
    expectInvalid(extra, 'staples.staples[0].price');

    expectInvalid({ version: 1, updated: '2026-12-24', addOnWeight: 0.3, staples: [staple({}), staple({})] }, 'duplicate staple id');
    expectInvalid({ version: 1, updated: '2026-12-24', addOnWeight: 2, staples: [staple({})] }, 'staples.addOnWeight');
    expectInvalid({ version: 1, updated: 'soon', addOnWeight: 0.3, staples: [staple({})] }, 'staples.updated');
  });
});

describe('findWardrobeGaps', () => {
  it('returns nothing for an empty wardrobe', () => {
    expect(findWardrobeGaps([], [], DEFAULT_RULES, DEFAULT_STAPLES)).toEqual({ emptyCategories: [], suggestions: [] });
  });

  it('skips staples the user already owns', () => {
    const wardrobe = [
      makeItem({ name: 'White sneakers', category: 'shoes', colors: ['white'] }),
      makeItem({ name: 'Plain tee', category: 'tops', colors: ['white'] }),
      makeItem({ name: 'Grey top', category: 'tops', colors: ['gray'] }),
      makeItem({ name: 'Jeans', category: 'bottoms', colors: ['indigo'] }),
    ];
    const gaps = findWardrobeGaps(wardrobe, [], DEFAULT_RULES, DEFAULT_STAPLES, { limit: 100 });
    const suggested = gaps.suggestions.map((s) => s.staple.id);
    expect(suggested).not.toContain('white-sneakers'); // keyword + color
    expect(suggested).not.toContain('white-tee'); // keyword + color
    expect(suggested).not.toContain('grey-tee'); // generic grey top, similar formality
    expect(suggested).not.toContain('dark-jeans'); // alias "indigo" → denim
    // A white tee is not a white oxford shirt.
    expect(suggested).toContain('white-oxford-shirt');
    expect(gaps.emptyCategories).toEqual([]);
  });

  it('surfaces shoes first when the user owns none', () => {
    const wardrobe = [
      makeItem({ name: 'Tee', category: 'tops', colors: ['white'] }),
      makeItem({ name: 'Sweater', category: 'tops', colors: ['navy'] }),
      makeItem({ name: 'Chinos', category: 'bottoms', colors: ['beige'] }),
      makeItem({ name: 'Jeans', category: 'bottoms', colors: ['denim'] }),
    ];
    const gaps = findWardrobeGaps(wardrobe, [], DEFAULT_RULES, DEFAULT_STAPLES);
    expect(gaps.emptyCategories).toEqual(['shoes']);
    expect(first(gaps.suggestions).staple.category).toBe('shoes');
    expect(gaps.suggestions.length).toBeLessThanOrEqual(6);
  });

  describe('hand-checked counts', () => {
    const red = makeItem({ name: 'Red top', category: 'tops', colors: ['red'] });
    const navy = makeItem({ name: 'Navy top', category: 'tops', colors: ['navy'] });
    const grey = makeItem({ name: 'Grey bottoms', category: 'bottoms', colors: ['grey'] });
    const orange = makeItem({ name: 'Orange bottoms', category: 'bottoms', colors: ['orange'] });
    const black = makeItem({ name: 'Black pair', category: 'shoes', colors: ['black'] });
    const wardrobe = [red, navy, grey, orange, black];

    it('counts a new pair of shoes against every valid top + bottoms pair', () => {
      const gaps = findWardrobeGaps(
        wardrobe,
        [],
        DEFAULT_RULES,
        catalog([staple({ id: 'white-sneakers', category: 'shoes', colors: ['white'], keywords: ['sneakers'] })]),
      );
      // (White, not brown: the rules read red + orange + brown as one warm tonal family.)
      // red+grey, navy+grey, navy+orange are fine; red+orange is an avoid pair.
      const s = first(gaps.suggestions);
      expect(s.newOutfits).toBe(3);
      expect(s.reason).toBe('Goes with both of your tops and both of your bottoms');
      expect(ids(s.pairsWith)).toEqual(expect.arrayContaining([navy.id, grey.id]));
      expect(s.pairsWith.length).toBeLessThanOrEqual(4);
    });

    it('does not count combinations with avoid-pair colors', () => {
      const gaps = findWardrobeGaps(
        wardrobe,
        [],
        DEFAULT_RULES,
        catalog([staple({ id: 'purple-top', colors: ['purple'] })]),
      );
      // purple + orange is an avoid pair, so only purple + grey + black counts.
      const s = first(gaps.suggestions);
      expect(s.newOutfits).toBe(1);
      expect(s.reason).toBe('Goes with 1 of your 2 bottoms and your one pair of shoes');
      expect(ids(s.pairsWith)).toEqual([grey.id, black.id]);
    });

    it('drops staples whose formality is too far from everything owned', () => {
      const gaps = findWardrobeGaps(
        wardrobe,
        [],
        DEFAULT_RULES,
        catalog([staple({ id: 'tux-shoes', category: 'shoes', colors: ['black'], formality: 3, keywords: ['patent'] })]),
      );
      expect(gaps.suggestions).toEqual([]);
    });

    it('counts add-ons against outfits the user can already make', () => {
      const gaps = findWardrobeGaps(
        wardrobe,
        [],
        DEFAULT_RULES,
        catalog([staple({ id: 'belt', category: 'belts', colors: ['black'], formality: 2, keywords: ['belt'] })]),
      );
      // Existing valid outfits: red+grey+black, navy+grey+black, navy+orange+black.
      const s = first(gaps.suggestions);
      expect(s.newOutfits).toBe(3);
      expect(s.reason).toBe('Finishes all 3 outfits you can already make');
    });

    it('ranks add-ons below core pieces with similar counts', () => {
      const gaps = findWardrobeGaps(
        wardrobe,
        [],
        DEFAULT_RULES,
        catalog([
          staple({ id: 'belt', category: 'belts', colors: ['black'], formality: 2, keywords: ['belt'] }),
          staple({ id: 'white-sneakers', category: 'shoes', colors: ['white'], keywords: ['sneakers'] }),
        ]),
      );
      expect(gaps.suggestions.map((s) => s.staple.id)).toEqual(['white-sneakers', 'belt']);
    });

    it('respects seasons', () => {
      const summerOnly = wardrobe.map((item) => ({ ...item, seasons: ['summer' as const] }));
      const gaps = findWardrobeGaps(
        summerOnly,
        [],
        DEFAULT_RULES,
        catalog([staple({ id: 'winter-boots', category: 'shoes', colors: ['brown'], seasons: ['winter'], keywords: ['boots'] })]),
      );
      expect(gaps.suggestions).toEqual([]);
    });
  });

  it('is deterministic', () => {
    const wardrobe = [
      makeItem({ name: 'Tee', category: 'tops', colors: ['white'] }),
      makeItem({ name: 'Shirt', category: 'tops', colors: ['light blue'] }),
      makeItem({ name: 'Chinos', category: 'bottoms', colors: ['khaki'] }),
      makeItem({ name: 'Boots', category: 'shoes', colors: ['brown'] }),
    ];
    const a = findWardrobeGaps(wardrobe, [], DEFAULT_RULES, DEFAULT_STAPLES);
    const b = findWardrobeGaps([...wardrobe], [], DEFAULT_RULES, DEFAULT_STAPLES);
    expect(a).toEqual(b);
    expect(a.suggestions.length).toBeGreaterThan(0);
  });

  it('handles a 300-item wardrobe quickly', () => {
    const palette = ['black', 'white', 'navy', 'grey', 'beige', 'olive', 'burgundy', 'red', 'green', 'orange', 'pink', 'denim'];
    const styles = ['casual', 'smart', 'sport', 'formal'];
    const wardrobe = Array.from({ length: 300 }, (_, i) =>
      makeItem({
        name: `Piece ${i}`,
        category: CATEGORIES[i % CATEGORIES.length] ?? 'tops',
        colors: [palette[i % palette.length] ?? 'black', ...(i % 5 === 0 ? [palette[(i * 7) % palette.length] ?? 'white'] : [])],
        styles: [styles[i % styles.length] ?? 'casual'],
        seasons: i % 3 === 0 ? ['winter'] : [],
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
      }),
    );
    const start = performance.now();
    const gaps = findWardrobeGaps(wardrobe, [], DEFAULT_RULES, DEFAULT_STAPLES);
    const elapsed = performance.now() - start;
    expect(gaps.suggestions.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(1000);
  });
});
