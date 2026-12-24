import { describe, expect, it } from 'vitest';
import { parsePrompt } from '../src/core/stylist/parsePrompt';
import { fixtureRules } from './stylistFixtures';

const rules = fixtureRules();

describe('parsePrompt', () => {
  it('reads an occasion and its formality', () => {
    const c = parsePrompt('Suggest a dinner outfit', rules);
    expect(c.occasionId).toBe('dinner');
    expect(c.formality).toEqual({ min: 2, max: 3 });
    expect(c.unmatched).toEqual([]);
  });

  it('matches multi-word occasion phrases first', () => {
    expect(parsePrompt('date night please', rules).occasionId).toBe('dinner');
  });

  it('turns "style these pants" into an anchor category', () => {
    const c = parsePrompt('style these pants', rules);
    expect(c.anchorCategories).toEqual(['bottoms']);
    expect(c.unmatched).toEqual([]);
  });

  it('handles style words, max pieces and negated colors', () => {
    const c = parsePrompt('minimalist look no black', rules);
    expect(c.styleWordIds).toEqual(['minimalist']);
    expect(c.maxPieces).toBe(4);
    expect(c.avoidColors).toEqual(['black']);
    expect(c.includeColors).toEqual([]);
  });

  it('negation carries across "or" and resolves aliases', () => {
    const c = parsePrompt('nothing gray or navy, but add some red', rules);
    expect(c.avoidColors).toEqual(['grey', 'navy']);
    expect(c.includeColors).toEqual(['red']);
  });

  it('reads season words and occasions together', () => {
    const c = parsePrompt('something for a cold hike', rules);
    expect(c.occasionId).toBe('hike');
    expect(c.seasons).toEqual(['winter']);
    expect(c.formality).toEqual({ min: 0, max: 1 });
  });

  it('adds seasons implied by the occasion', () => {
    const c = parsePrompt('beach day in summer', rules);
    expect(c.occasionId).toBe('beach');
    expect(c.seasons).toEqual(['summer']);
  });

  it('excludes categories with "without"', () => {
    const c = parsePrompt('casual look without a jacket', rules);
    expect(c.excludeCategories).toEqual(['outerwear']);
    expect(c.anchorCategories).toEqual([]);
    expect(c.formality).toEqual({ min: 0, max: 1 });
  });

  it('"not too formal" lowers formality, intersecting with the occasion', () => {
    expect(parsePrompt('not too formal', rules).formality).toEqual({ min: 0, max: 2 });
    expect(parsePrompt('dinner but not too formal', rules).formality).toEqual({ min: 2, max: 2 });
  });

  it('prefers the occasion when a formality word conflicts with it', () => {
    expect(parsePrompt('casual dinner', rules).formality).toEqual({ min: 2, max: 3 });
  });

  it('reports meaningful words it did not understand', () => {
    const c = parsePrompt('a quirky vintage outfit for me', rules);
    expect(c.unmatched).toEqual(['quirky', 'vintage']);
  });

  it('returns empty constraints for an empty prompt', () => {
    const c = parsePrompt('   ', rules);
    expect(c.occasionId).toBeNull();
    expect(c.formality).toBeNull();
    expect(c.seasons).toEqual([]);
    expect(c.unmatched).toEqual([]);
  });
});
