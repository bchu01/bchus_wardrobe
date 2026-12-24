import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  cropToPixels,
  displayBlob,
  hasTransparentDisplay,
  MAX_ERASE_SIZE,
  MAX_ERASE_STROKE_POINTS,
  MAX_ERASE_STROKES,
  MAX_OUTLINE_POINTS,
  MIN_ERASE_SIZE,
  normalizeErase,
  normalizeOutline,
  outlineBounds,
  polygonArea,
  isCategory,
  normalizeCrop,
  normalizeDraft,
  parseTags,
  swatchFor,
  type ClothingItemDraft,
} from '../src/core/models/clothing';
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

describe('categories', () => {
  it('lists hats first and belts between tops and bottoms', () => {
    expect(CATEGORIES.slice(0, 4)).toEqual(['hats', 'tops', 'belts', 'bottoms']);
  });

  it('drops a layer on categories that are not layered', () => {
    expect(normalizeDraft(draft({ category: 'belts', layer: 'outer' })).layer).toBeNull();
    expect(normalizeDraft(draft({ category: 'tops', layer: 'mid' })).layer).toBe('mid');
    expect(normalizeDraft(draft({ category: 'hats' })).name).toBe('Hat');
  });
});

describe('swatchFor', () => {
  it('uses known swatches, then valid CSS color names, else null', () => {
    expect(swatchFor('navy')).toBe('#1f2d4d');
    expect(swatchFor('teal', (v) => v === 'teal')).toBe('teal');
    expect(swatchFor('forest green', (v) => v === 'forestgreen')).toBe('forestgreen');
    expect(swatchFor('heather')).toBeNull();
  });
});

describe('isCategory', () => {
  it('accepts known categories only', () => {
    expect(isCategory('bottoms')).toBe(true);
    expect(isCategory('socks')).toBe(false);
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

describe('photoFileName', () => {
  it('slugifies names and picks an extension from the type', async () => {
    const { photoFileName } = await import('../src/core/services/shareFiles');
    expect(photoFileName('Navy Oxford Shirt!', 'image/jpeg')).toBe('navy-oxford-shirt.jpg');
    expect(photoFileName('Tee', 'image/png', '-cutout')).toBe('tee-cutout.png');
    expect(photoFileName('  ', 'image/heic')).toBe('clothing.heic');
  });
});

describe('normalizeCrop', () => {
  it('treats a missing or whole-photo crop as no crop', () => {
    expect(normalizeCrop(null)).toBeNull();
    expect(normalizeCrop(undefined)).toBeNull();
    expect(normalizeCrop({ x: 0, y: 0, width: 1, height: 1 })).toBeNull();
  });

  it('keeps a valid crop unchanged', () => {
    expect(normalizeCrop({ x: 0.1, y: 0.2, width: 0.5, height: 0.4 })).toEqual({ x: 0.1, y: 0.2, width: 0.5, height: 0.4 });
  });

  it('clamps crops that spill outside the photo', () => {
    const crop = normalizeCrop({ x: 0.8, y: -0.2, width: 0.5, height: 0.5 });
    expect(crop).toEqual({ x: 0.5, y: 0, width: 0.5, height: 0.5 });
  });

  it('enforces a minimum size and rejects non-numbers', () => {
    expect(normalizeCrop({ x: 0.5, y: 0.5, width: 0, height: Number.NaN })).toEqual({ x: 0.5, y: 0, width: 0.05, height: 1 });
  });
});

describe('cropToPixels', () => {
  it('converts fractions into whole pixels inside the image', () => {
    expect(cropToPixels({ x: 0.25, y: 0.1, width: 0.5, height: 0.8 }, 400, 300)).toEqual({ x: 100, y: 30, width: 200, height: 240 });
  });

  it('never exceeds the image or returns an empty region', () => {
    expect(cropToPixels({ x: 0.999, y: 0.999, width: 0.5, height: 0.5 }, 10, 10)).toEqual({ x: 9, y: 9, width: 1, height: 1 });
    expect(cropToPixels({ x: 0, y: 0, width: 0.001, height: 0.001 }, 10, 10)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });
});

describe('displayBlob', () => {
  const original = new Blob(['o']);
  const cropped = new Blob(['c']);
  const cutout = new Blob(['x']);
  it('prefers the cutout, then the manual crop, then the original', () => {
    expect(displayBlob({ original, cutout, cropped })).toBe(cutout);
    expect(displayBlob({ original, cutout: null, cropped })).toBe(cropped);
    expect(displayBlob({ original })).toBe(original);
  });
});

describe('traced outlines', () => {
  const square = [
    { x: 0.2, y: 0.2 },
    { x: 0.6, y: 0.2 },
    { x: 0.6, y: 0.7 },
    { x: 0.2, y: 0.7 },
  ];

  it('measures the enclosed area', () => {
    expect(polygonArea(square)).toBeCloseTo(0.2);
    expect(polygonArea([...square].reverse())).toBeCloseTo(0.2);
  });

  it('finds the bounding box', () => {
    const b = outlineBounds(square);
    expect(b.x).toBeCloseTo(0.2);
    expect(b.y).toBeCloseTo(0.2);
    expect(b.width).toBeCloseTo(0.4);
    expect(b.height).toBeCloseTo(0.5);
  });

  it('rejects missing, too-short or tiny traces', () => {
    expect(normalizeOutline(null)).toBeNull();
    expect(normalizeOutline(square.slice(0, 2))).toBeNull();
    expect(normalizeOutline([{ x: 0.5, y: 0.5 }, { x: 0.51, y: 0.5 }, { x: 0.5, y: 0.51 }])).toBeNull();
  });

  it('clamps points into the photo and drops non-numbers', () => {
    const outline = normalizeOutline([{ x: -0.2, y: 0.1 }, { x: 0.9, y: Number.NaN }, { x: 1.4, y: 0.1 }, { x: 0.5, y: 0.8 }]);
    expect(outline).toEqual([{ x: 0, y: 0.1 }, { x: 1, y: 0.1 }, { x: 0.5, y: 0.8 }]);
  });

  it('thins very long traces', () => {
    const circle = Array.from({ length: 3000 }, (_, i) => {
      const a = (i / 3000) * Math.PI * 2;
      return { x: 0.5 + 0.3 * Math.cos(a), y: 0.5 + 0.3 * Math.sin(a) };
    });
    expect(normalizeOutline(circle)?.length).toBe(MAX_OUTLINE_POINTS);
  });

  it('reports a transparent display for traced crops and cutouts', () => {
    const blob = new Blob(['x']);
    expect(hasTransparentDisplay({ cutout: blob })).toBe(true);
    expect(hasTransparentDisplay({ cropped: blob, outline: square })).toBe(true);
    expect(hasTransparentDisplay({ cropped: blob, outline: null })).toBe(false);
  });

  it('reports a transparent display for erased photos', () => {
    const blob = new Blob(['x']);
    const erase = [{ points: [{ x: 0.5, y: 0.5 }], size: 0.05 }];
    expect(hasTransparentDisplay({ cropped: blob, outline: null, erase })).toBe(true);
    expect(hasTransparentDisplay({ cropped: blob, outline: null, erase: [] })).toBe(false);
    expect(hasTransparentDisplay({ cropped: null, outline: null, erase })).toBe(false);
  });
});

describe('normalizeErase', () => {
  it('returns null when there is nothing to erase', () => {
    expect(normalizeErase(null)).toBeNull();
    expect(normalizeErase(undefined)).toBeNull();
    expect(normalizeErase([])).toBeNull();
    expect(normalizeErase([{ points: [], size: 0.05 }])).toBeNull();
    expect(normalizeErase([{ points: [{ x: Number.NaN, y: 0.2 }], size: 0.05 }])).toBeNull();
  });

  it('drops strokes with an unusable size and clamps the rest', () => {
    const p = [{ x: 0.5, y: 0.5 }];
    expect(normalizeErase([{ points: p, size: 0 }])).toBeNull();
    expect(normalizeErase([{ points: p, size: Number.POSITIVE_INFINITY }])).toBeNull();
    expect(normalizeErase([{ points: p, size: 0.0001 }])).toEqual([{ points: p, size: MIN_ERASE_SIZE }]);
    expect(normalizeErase([{ points: p, size: 3 }])).toEqual([{ points: p, size: MAX_ERASE_SIZE }]);
  });

  it('clamps points into the photo, drops non-numbers and near-duplicates', () => {
    const result = normalizeErase([
      {
        points: [
          { x: -0.5, y: 0.2 },
          { x: 0.0005, y: 0.2 },
          { x: 0.3, y: Number.NaN },
          { x: 1.2, y: 1.5 },
        ],
        size: 0.05,
      },
    ]);
    expect(result).toEqual([{ points: [{ x: 0, y: 0.2 }, { x: 1, y: 1 }], size: 0.05 }]);
  });

  it('keeps a single-point dab', () => {
    expect(normalizeErase([{ points: [{ x: 0.4, y: 0.6 }], size: 0.1 }])).toEqual([
      { points: [{ x: 0.4, y: 0.6 }], size: 0.1 },
    ]);
  });

  it('thins long strokes, keeping both ends', () => {
    // A zigzag, so no point is close enough to its neighbour to be dropped as a duplicate.
    const points = Array.from({ length: 3000 }, (_, i) => ({ x: i / 2999, y: i % 2 === 0 ? 0.2 : 0.8 }));
    const stroke = normalizeErase([{ points, size: 0.05 }])?.[0];
    expect(stroke?.points.length).toBe(MAX_ERASE_STROKE_POINTS);
    expect(stroke?.points[0]).toEqual({ x: 0, y: 0.2 });
    expect(stroke?.points[stroke.points.length - 1]).toEqual({ x: 1, y: 0.8 });
  });

  it('keeps the end of a slow stroke', () => {
    const points = Array.from({ length: 50 }, (_, i) => ({ x: 0.5 + i * 0.0003, y: 0.5 }));
    const stroke = normalizeErase([{ points, size: 0.05 }])?.[0];
    expect(stroke?.points[stroke.points.length - 1]).toEqual({ x: 0.5 + 49 * 0.0003, y: 0.5 });
  });

  it('caps the number of strokes, keeping the first ones', () => {
    const strokes = Array.from({ length: MAX_ERASE_STROKES + 25 }, (_, i) => ({
      points: [{ x: (i % 100) / 100, y: 0.5 }],
      size: 0.05,
    }));
    const result = normalizeErase(strokes);
    expect(result?.length).toBe(MAX_ERASE_STROKES);
    expect(result?.[0]).toEqual(strokes[0]);
  });
});
