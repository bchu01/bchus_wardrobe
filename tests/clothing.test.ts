import { describe, expect, it } from 'vitest';
import { isCategory, normalizeDraft, parseTags, type ClothingItemDraft } from '../src/core/models/clothing';
import { fitWithin, ImageImportError } from '../src/core/services/imageProcessing';

const draft = (overrides: Partial<ClothingItemDraft> = {}): ClothingItemDraft => ({
  name: '',
  category: 'tops',
  layer: null,
  colors: [],
  seasons: [],
  styles: [],
  tags: [],
  notes: '',
  ...overrides,
});

describe('parseTags', () => {
  it('splits, trims, lowercases and de-duplicates', () => {
    expect(parseTags(' Linen, work ,, LINEN ,summer')).toEqual(['linen', 'work', 'summer']);
  });

  it('returns an empty list for blank input', () => {
    expect(parseTags('  ,  ')).toEqual([]);
  });
});

describe('normalizeDraft', () => {
  it('trims the name and notes and de-duplicates attribute lists', () => {
    const result = normalizeDraft(
      draft({ name: '  Oxford shirt ', notes: ' fits well ', colors: ['Blue', 'blue '], seasons: ['summer', 'summer'] }),
    );
    expect(result.name).toBe('Oxford shirt');
    expect(result.notes).toBe('fits well');
    expect(result.colors).toEqual(['blue']);
    expect(result.seasons).toEqual(['summer']);
  });

  it('derives a readable default name from color and category', () => {
    expect(normalizeDraft(draft({ colors: ['navy'], category: 'outerwear' })).name).toBe('Navy jacket');
    expect(normalizeDraft(draft({ category: 'shoes' })).name).toBe('Shoes');
  });
});

describe('isCategory', () => {
  it('accepts known categories only', () => {
    expect(isCategory('bottoms')).toBe(true);
    expect(isCategory('hats')).toBe(false);
  });
});

describe('fitWithin', () => {
  it('scales the longest edge down to the limit, preserving aspect ratio', () => {
    expect(fitWithin(4032, 3024, 480)).toEqual({ width: 480, height: 360 });
    expect(fitWithin(3024, 4032, 480)).toEqual({ width: 360, height: 480 });
  });

  it('never upscales small images', () => {
    expect(fitWithin(200, 100, 480)).toEqual({ width: 200, height: 100 });
  });

  it('rejects images without dimensions', () => {
    expect(() => fitWithin(0, 100, 480)).toThrow(ImageImportError);
  });
});

describe('pluralize', () => {
  it('handles one and many', async () => {
    const { pluralize } = await import('../src/core/utils/format');
    expect(pluralize(1, 'outfit')).toBe('1 outfit');
    expect(pluralize(0, 'outfit')).toBe('0 outfits');
    expect(pluralize(2, 'piece')).toBe('2 pieces');
  });
});
