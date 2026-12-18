import { describe, expect, it } from 'vitest';
import { copyName, groupBySlot, normalizeOutfitDraft, slotForItem } from '../src/core/models/outfit';
import { makeItem } from './fixtures';

describe('slotForItem', () => {
  it('uses the explicit layer when set', () => {
    expect(slotForItem({ category: 'tops', layer: 'mid' })).toBe('mid');
    expect(slotForItem({ category: 'outerwear', layer: 'mid' })).toBe('mid');
  });

  it('falls back to a category default', () => {
    expect(slotForItem({ category: 'tops', layer: null })).toBe('base');
    expect(slotForItem({ category: 'outerwear', layer: null })).toBe('outer');
    expect(slotForItem({ category: 'shoes', layer: null })).toBe('shoes');
  });
});

describe('groupBySlot', () => {
  it('orders groups outer → base → bottoms → shoes and omits empty slots', () => {
    const shoes = makeItem({ category: 'shoes' });
    const tee = makeItem({ category: 'tops' });
    const coat = makeItem({ category: 'outerwear' });
    const jeans = makeItem({ category: 'bottoms' });
    const groups = groupBySlot([shoes, tee, coat, jeans]);
    expect(groups.map((g) => g.slot)).toEqual(['outer', 'base', 'bottoms', 'shoes']);
    expect(groups[1]?.items).toEqual([tee]);
  });
});

describe('normalizeOutfitDraft', () => {
  it('names untitled outfits and de-duplicates pieces and tags', () => {
    expect(normalizeOutfitDraft({ name: '  ', itemIds: ['a', 'b', 'a'], tags: [' Work', 'work'], notes: ' x ' })).toEqual({
      name: 'Untitled outfit',
      itemIds: ['a', 'b'],
      tags: ['work'],
      notes: 'x',
    });
  });
});

describe('copyName', () => {
  it('produces unique copy names', () => {
    expect(copyName('Dinner', ['Dinner'])).toBe('Dinner (copy)');
    expect(copyName('Dinner', ['Dinner', 'Dinner (copy)'])).toBe('Dinner (copy 2)');
    expect(copyName('Dinner (copy)', ['Dinner', 'Dinner (copy)'])).toBe('Dinner (copy 2)');
  });
});
