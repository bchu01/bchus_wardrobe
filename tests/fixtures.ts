import type { ClothingItem } from '../src/core/models/clothing';

let counter = 0;

/** Builds a synthetic ClothingItem record for pure-logic tests. */
export function makeItem(overrides: Partial<ClothingItem> = {}): ClothingItem {
  counter += 1;
  return {
    id: `item-${counter}`,
    name: `Item ${counter}`,
    category: 'tops',
    layer: null,
    colors: [],
    seasons: [],
    styles: [],
    tags: [],
    notes: '',
    imageId: `image-${counter}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** First element of an array, failing the test clearly if it is empty. */
export function first<T>(values: readonly T[]): T {
  const value = values[0];
  if (value === undefined) throw new Error('Expected a non-empty array');
  return value;
}
