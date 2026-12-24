import { describe, expect, it } from 'vitest';
import { COLOR_SWATCHES } from '../src/core/models/clothing';
import { emptyStyleProfile, isEmptyStyleProfile, normalizeStyleProfile, type StyleProfile } from '../src/core/models/styleProfile';
import { analyzeInspirationPixels, inspirationPalette } from '../src/core/services/inspirationPalette';
import { suggestOutfits } from '../src/core/stylist/rulesStylist';
import { prepareProfile, scoreOutfit } from '../src/core/stylist/scoring';
import { buildStylistProfile } from '../src/core/stylist/stylistProfile';
import { buildThisOrThat, MIN_THIS_OR_THAT } from '../src/core/stylist/thisOrThat';
import { DEFAULT_RULES } from '../src/core/stylist/rules';
import type { StylistProfile } from '../src/core/stylist/types';
import { makeItem } from './fixtures';
import { constraintsOf, fixtureRules, fixtureWardrobe, makeContext, makeRequest, seeded } from './stylistFixtures';

const NOW = '2026-12-24T00:00:00.000Z';

const profileOf = (overrides: Partial<StyleProfile>): StylistProfile => ({
  profile: { ...emptyStyleProfile(NOW), ...overrides },
  palette: [],
  ai: null,
});

describe('normalizeStyleProfile', () => {
  it('cleans, de-duplicates and keeps avoided colors out of favorites', () => {
    const profile = normalizeStyleProfile(
      {
        favoriteColors: [' Navy', 'navy', 'RED', 'light  blue'],
        avoidColors: ['red', 'Orange'],
        styleWords: ['Minimalist', 'unknown', 'minimalist'],
        formalityLean: 2,
      },
      NOW,
      { knownStyleWords: new Set(['minimalist']) },
    );
    expect(profile).toEqual({
      favoriteColors: ['navy', 'light blue'],
      avoidColors: ['red', 'orange'],
      styleWords: ['minimalist'],
      formalityLean: 2,
      updatedAt: NOW,
    });
  });

  it('drops unknown colors and invalid formality', () => {
    const profile = normalizeStyleProfile(
      { favoriteColors: ['navy', 'chartreuse'], avoidColors: [], styleWords: [], formalityLean: 7 as unknown as null },
      NOW,
      { knownColors: new Set(['navy']) },
    );
    expect(profile.favoriteColors).toEqual(['navy']);
    expect(profile.formalityLean).toBeNull();
  });

  it('knows when a profile is empty', () => {
    expect(isEmptyStyleProfile(null)).toBe(true);
    expect(isEmptyStyleProfile(emptyStyleProfile(NOW))).toBe(true);
    expect(isEmptyStyleProfile({ ...emptyStyleProfile(NOW), formalityLean: 0 })).toBe(false);
  });
});

// ---------------------------------------------------------------- Pixels ----

type Rgb = [number, number, number];
const hex = (value: string): Rgb => {
  const n = Number.parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const WHITE: Rgb = [255, 255, 255];

/** Synthetic RGBA image from a per-pixel color function (null = transparent). */
function paint(width: number, height: number, colorAt: (x: number, y: number) => Rgb | null) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const c = colorAt(x, y);
      const o = (y * width + x) * 4;
      if (c) {
        data[o] = c[0];
        data[o + 1] = c[1];
        data[o + 2] = c[2];
        data[o + 3] = 255;
      }
    }
  }
  return { data, width, height };
}

describe('analyzeInspirationPixels', () => {
  const navy = hex(COLOR_SWATCHES.navy);
  const red = hex(COLOR_SWATCHES.red);

  it('trims white app chrome bands around a screenshot', () => {
    // Status bar, toolbar and side margins in white around a navy-over-red picture.
    const image = paint(100, 200, (x, y) => {
      if (y < 20 || y >= 170 || x < 10 || x >= 90) return WHITE;
      return y < 95 ? navy : red;
    });
    const colors = analyzeInspirationPixels(image);
    expect(colors.map((c) => c.name).sort()).toEqual(['navy', 'red']);
    expect(colors.every((c) => Math.abs(c.share - 0.5) < 0.05)).toBe(true);
  });

  it('ignores a dominant white page background but keeps the subject', () => {
    const image = paint(100, 100, (x, y) => (x >= 45 && x < 55 && y >= 10 && y < 90 ? navy : WHITE));
    expect(analyzeInspirationPixels(image)).toEqual([{ name: 'navy', share: 1 }]);
  });

  it('keeps white when it is the whole picture (a white outfit filling the frame)', () => {
    expect(analyzeInspirationPixels(paint(60, 80, () => WHITE))).toEqual([{ name: 'white', share: 1 }]);
  });

  it('counts every color of a full-bleed photo and skips transparent pixels', () => {
    const olive = hex(COLOR_SWATCHES.olive);
    const beige = hex(COLOR_SWATCHES.beige);
    const image = paint(80, 80, (x, y) => (y < 10 ? null : x < 40 ? olive : beige));
    const colors = analyzeInspirationPixels(image);
    expect(colors.map((c) => c.name).sort()).toEqual(['beige', 'olive']);
    expect(colors.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1);
  });

  it('returns nothing for empty or malformed images', () => {
    expect(analyzeInspirationPixels({ data: new Uint8ClampedArray(0), width: 0, height: 0 })).toEqual([]);
    expect(analyzeInspirationPixels({ data: new Uint8ClampedArray(4), width: 10, height: 10 })).toEqual([]);
  });
});

describe('inspirationPalette', () => {
  it('averages shares across photos, drops noise and renormalises', () => {
    const palette = inspirationPalette([
      { colors: [{ name: 'navy', share: 0.6 }, { name: 'white', share: 0.4 }] },
      { colors: [{ name: 'navy', share: 0.5 }, { name: 'beige', share: 0.45 }, { name: 'red', share: 0.05 }] },
    ]);
    expect(palette.map((c) => c.name)).toEqual(['navy', 'beige', 'white']);
    expect(palette.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1);
    expect(inspirationPalette([])).toEqual([]);
  });

  it('builds a stylist profile only when there is something to use', () => {
    expect(buildStylistProfile(null, [])).toBeNull();
    expect(buildStylistProfile(emptyStyleProfile(NOW), [])).toBeNull();
    const fromPhotos = buildStylistProfile(null, [{ colors: [{ name: 'navy', share: 1 }] }]);
    expect(fromPhotos).toEqual({ profile: null, palette: [{ name: 'navy', share: 1 }], ai: null });
  });
});

// ---------------------------------------------------------------- Scoring ----

describe('style profile in scoring', () => {
  const rules = fixtureRules();
  const { items, list } = fixtureWardrobe();
  const casual = [items.tee, items.jeans, items.sneakers]; // white, blue, white
  const neutral = [items.hoodie, items.trousers, items.loafers]; // grey, charcoal, brown

  it('boosts favorite colors and names them as a reason', () => {
    const likesBlue = scoreOutfit(casual, constraintsOf(), rules, makeContext(list, { profile: profileOf({ favoriteColors: ['blue'] }) }));
    const likesRed = scoreOutfit(casual, constraintsOf(), rules, makeContext(list, { profile: profileOf({ favoriteColors: ['red'] }) }));
    expect(likesBlue.score).toBeGreaterThan(likesRed.score);
    expect(likesBlue.reasons).toContain('Matches your style: blue');
    expect(likesRed.reasons.some((r) => r.startsWith('Matches your style'))).toBe(false);
  });

  it('penalises avoided colors more strongly than a favorite boosts', () => {
    const profile = profileOf({ favoriteColors: ['blue'], avoidColors: ['light blue'] });
    const mixed = [items.oxford, items.jeans, items.loafers]; // light blue (avoided) + blue (favorite)
    const withProfile = scoreOutfit(mixed, constraintsOf(), rules, makeContext(list, { profile }));
    const without = scoreOutfit(mixed, constraintsOf(), rules, makeContext(list));
    const plain = scoreOutfit(neutral, constraintsOf(), rules, makeContext(list, { profile }));
    expect(withProfile.components.profile).toBe(0);
    expect(withProfile.score).toBeLessThan(without.score);
    expect(withProfile.score).toBeLessThan(plain.score);
    expect(withProfile.reasons.some((r) => r.startsWith('Matches your style'))).toBe(false);
  });

  it('never penalises a color the prompt asks for', () => {
    const profile = profileOf({ avoidColors: ['blue'] });
    const avoided = scoreOutfit(casual, constraintsOf(), rules, makeContext(list, { profile }));
    const asked = scoreOutfit(casual, constraintsOf({ includeColors: ['blue'] }), rules, makeContext(list, { profile }));
    expect(avoided.components.profile).toBe(0);
    expect(asked.components.profile).toBeGreaterThan(0);
  });

  it('nudges toward the usual formality unless the prompt sets one', () => {
    const profile = profileOf({ formalityLean: 0 });
    const ctx = makeContext(list, { profile });
    const lounge = [items.hoodie, items.jeans, items.sneakers];
    const smart = [items.oxford, items.trousers, items.loafers];
    expect(scoreOutfit(lounge, constraintsOf(), rules, ctx).components.profile).toBeGreaterThan(
      scoreOutfit(smart, constraintsOf(), rules, ctx).components.profile ?? 1,
    );
    const dressy = constraintsOf({ formality: { min: 2, max: 3 } });
    expect(scoreOutfit(smart, dressy, rules, ctx).components.profile).toBeUndefined();
    expect(scoreOutfit(smart, dressy, rules, ctx).score).toBeGreaterThan(scoreOutfit(lounge, dressy, rules, ctx).score);
  });

  it('uses profile style words only when the prompt has none', () => {
    const profile = profileOf({ styleWords: ['minimalist'] });
    const ctx = makeContext(list, { profile });
    const calm = scoreOutfit(neutral, constraintsOf(), rules, ctx);
    const bright = scoreOutfit([items.oxford, items.jeans, items.sneakers], constraintsOf(), rules, ctx);
    expect(calm.components.profile).toBeGreaterThan(bright.components.profile ?? 1);
    expect(calm.reasons).toContain('Fits your minimalist style');
    expect(scoreOutfit(neutral, constraintsOf({ styleWordIds: ['monochrome'] }), rules, ctx).components.profile).toBeUndefined();
  });

  it('boosts inspiration palette colors', () => {
    const palette: StylistProfile = { profile: null, palette: [{ name: 'blue', share: 0.5 }, { name: 'white', share: 0.5 }], ai: null };
    const ctx = makeContext(list, { profile: palette });
    const fits = scoreOutfit(casual, constraintsOf(), rules, ctx);
    const other = scoreOutfit(neutral, constraintsOf(), rules, ctx);
    expect(fits.components.profile).toBeGreaterThan(other.components.profile ?? 1);
    expect(fits.reasons).toContain('Matches your style: white and blue');
  });

  it('ignores an empty profile', () => {
    expect(prepareProfile(profileOf({}), rules)).toBeNull();
    expect(prepareProfile(null, rules)).toBeNull();
    const score = scoreOutfit(casual, constraintsOf(), rules, makeContext(list, { profile: profileOf({}) }));
    expect(score.components.profile).toBeUndefined();
  });

  it('steers suggestions away from avoided colors unless asked for', () => {
    const ctx = makeContext(list, { profile: profileOf({ avoidColors: ['blue'] }) });
    const result = suggestOutfits(rules, makeRequest(''), ctx, seeded(3));
    if (!result.ok) throw new Error(result.message);
    expect(result.suggestions.some((s) => s.itemIds.includes(items.jeans.id))).toBe(false);

    const asked = suggestOutfits(rules, makeRequest('blue'), ctx, seeded(3));
    if (!asked.ok) throw new Error(asked.message);
    expect(asked.suggestions.some((s) => s.itemIds.includes(items.jeans.id))).toBe(true);
  });
});

describe('buildThisOrThat', () => {
  it('builds distinct contrasting pairs from real items', () => {
    const { list } = fixtureWardrobe();
    const owned = new Set(list.map((i) => i.id));
    const pairs = buildThisOrThat(DEFAULT_RULES, list, seeded(7));
    expect(pairs.length).toBeGreaterThanOrEqual(MIN_THIS_OR_THAT);
    for (const pair of pairs) {
      expect([...pair.a.itemIds, ...pair.b.itemIds].every((id) => owned.has(id))).toBe(true);
      expect([...pair.a.itemIds].sort()).not.toEqual([...pair.b.itemIds].sort());
    }
  });

  it('skips tiny wardrobes', () => {
    const tiny = [makeItem({ category: 'tops' }), makeItem({ category: 'bottoms' })];
    expect(buildThisOrThat(DEFAULT_RULES, tiny, seeded(1))).toEqual([]);
  });
});
