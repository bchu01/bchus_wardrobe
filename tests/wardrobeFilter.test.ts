import { describe, expect, it } from 'vitest';
import {
  collectFacets,
  countByCategory,
  EMPTY_FILTER,
  filterItems,
  isFilterActive,
  type WardrobeFilter,
} from '../src/core/services/wardrobeFilter';
import { makeItem } from './fixtures';

const tee = makeItem({ name: 'White tee', category: 'tops', colors: ['white'], seasons: ['summer'], styles: ['casual'], tags: ['cotton'] });
const shirt = makeItem({ name: 'Oxford shirt', category: 'tops', colors: ['blue'], seasons: ['spring', 'autumn'], styles: ['smart'] });
const jeans = makeItem({ name: 'Jeans', category: 'bottoms', colors: ['blue'], seasons: ['autumn', 'winter'], styles: ['casual'], notes: 'raw denim' });
const items = [tee, shirt, jeans];

const f = (overrides: Partial<WardrobeFilter>): WardrobeFilter => ({ ...EMPTY_FILTER, ...overrides });
const names = (filter: WardrobeFilter) => filterItems(items, filter).map((i) => i.name);

describe('filterItems', () => {
  it('returns everything for an empty filter', () => {
    expect(names(EMPTY_FILTER)).toEqual(['White tee', 'Oxford shirt', 'Jeans']);
  });

  it('filters by category', () => {
    expect(names(f({ category: 'bottoms' }))).toEqual(['Jeans']);
  });

  it('ORs values within a facet', () => {
    expect(names(f({ colors: ['white', 'blue'] }))).toEqual(['White tee', 'Oxford shirt', 'Jeans']);
  });

  it('ANDs across facets', () => {
    expect(names(f({ colors: ['blue'], styles: ['casual'] }))).toEqual(['Jeans']);
    expect(names(f({ category: 'tops', seasons: ['autumn'] }))).toEqual(['Oxford shirt']);
  });

  it('searches name, tags, notes, colors and category, requiring every word', () => {
    expect(names(f({ query: 'cotton' }))).toEqual(['White tee']);
    expect(names(f({ query: 'DENIM' }))).toEqual(['Jeans']);
    expect(names(f({ query: 'blue tops' }))).toEqual(['Oxford shirt']);
    expect(names(f({ query: 'nothing-matches' }))).toEqual([]);
  });
});

describe('isFilterActive', () => {
  it('detects any active criterion', () => {
    expect(isFilterActive(EMPTY_FILTER)).toBe(false);
    expect(isFilterActive(f({ query: '   ' }))).toBe(false);
    expect(isFilterActive(f({ seasons: ['winter'] }))).toBe(true);
  });
});

describe('collectFacets / countByCategory', () => {
  it('lists only values present, seasons in calendar order', () => {
    expect(collectFacets(items)).toEqual({
      colors: ['blue', 'white'],
      seasons: ['spring', 'summer', 'autumn', 'winter'],
      styles: ['casual', 'smart'],
    });
  });

  it('counts items per category', () => {
    expect(countByCategory(items)).toEqual({ tops: 2, bottoms: 1 });
  });
});
