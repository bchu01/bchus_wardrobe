import { describe, expect, it } from 'vitest';
import type { Outfit } from '../src/core/models/outfit';
import { computeInsights, MISSING_KEY, percentOf } from '../src/core/services/wardrobeInsights';
import { makeItem } from './fixtures';

const outfit = (id: string, itemIds: string[]): Outfit => ({
  id,
  name: id,
  itemIds,
  tags: [],
  notes: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

describe('percentOf', () => {
  it('rounds to whole percent and handles an empty wardrobe', () => {
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(2, 3)).toBe(67);
    expect(percentOf(0, 0)).toBe(0);
  });
});

describe('computeInsights', () => {
  it('is empty for an empty wardrobe', () => {
    const insights = computeInsights([], []);
    expect(insights).toMatchObject({ totalItems: 0, totalOutfits: 0, byCategory: [], byColor: [], mostUsed: [], unused: [] });
    expect(insights.averagePiecesPerOutfit).toBe(0);
  });

  it('breaks categories down in display order, skipping empty ones', () => {
    const items = [
      makeItem({ category: 'shoes' }),
      makeItem({ category: 'tops' }),
      makeItem({ category: 'tops' }),
      makeItem({ category: 'hats' }),
    ];
    const { byCategory } = computeInsights(items, []);
    expect(byCategory.map((r) => [r.key, r.count, r.percent])).toEqual([
      ['hats', 1, 25],
      ['tops', 2, 50],
      ['shoes', 1, 25],
    ]);
    expect(byCategory.map((r) => r.label)).toEqual(['Hats', 'Tops', 'Shoes']);
  });

  it('counts multi-colored items under each color, case-insensitively, with a "none" row', () => {
    const items = [
      makeItem({ colors: ['black', 'white'] }),
      makeItem({ colors: ['Black'] }),
      makeItem({ colors: [] }),
      makeItem({ colors: ['navy'] }),
    ];
    const { byColor } = computeInsights(items, []);
    expect(byColor.map((r) => [r.key, r.label, r.count, r.percent])).toEqual([
      ['black', 'Black', 2, 50],
      ['navy', 'Navy', 1, 25],
      ['white', 'White', 1, 25],
      [MISSING_KEY, 'No color set', 1, 25],
    ]);
  });

  it('keeps seasons in calendar order', () => {
    const items = [makeItem({ seasons: ['winter', 'spring'] }), makeItem({ seasons: ['winter'] })];
    expect(computeInsights(items, []).bySeason.map((r) => r.key)).toEqual(['spring', 'winter']);
  });

  it('counts styles and ignores blank values', () => {
    const items = [makeItem({ styles: ['casual', ' '] }), makeItem({ styles: ['casual', 'smart'] })];
    expect(computeInsights(items, []).byStyle.map((r) => [r.key, r.count])).toEqual([
      ['casual', 2],
      ['smart', 1],
    ]);
  });

  it('ranks items by how many outfits use them and lists unused items newest first', () => {
    const tee = makeItem({ name: 'Tee', createdAt: '2026-01-01T00:00:00.000Z' });
    const jeans = makeItem({ name: 'Jeans', createdAt: '2026-01-02T00:00:00.000Z' });
    const coat = makeItem({ name: 'Coat', createdAt: '2026-01-03T00:00:00.000Z' });
    const scarf = makeItem({ name: 'Scarf', createdAt: '2026-01-04T00:00:00.000Z' });
    const outfits = [outfit('a', [tee.id, jeans.id]), outfit('b', [tee.id, tee.id, 'deleted-item'])];
    const insights = computeInsights([tee, jeans, coat, scarf], outfits);
    expect(insights.mostUsed.map((u) => [u.item.name, u.outfits])).toEqual([
      ['Tee', 2],
      ['Jeans', 1],
    ]);
    expect(insights.unused.map((i) => i.name)).toEqual(['Scarf', 'Coat']);
    // Pieces: outfit a = 2, outfit b = 1 (duplicate and missing ids ignored) → 1.5
    expect(insights.averagePiecesPerOutfit).toBe(1.5);
    expect(insights.totalOutfits).toBe(2);
  });
});
