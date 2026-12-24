import { describe, expect, it } from 'vitest';
import { COLOR_SWATCHES } from '../src/core/models/clothing';
import { classifyRgb, detectColors, mergeDetectedColors, type PixelImage } from '../src/core/services/colorDetection';

type Rgba = [number, number, number, number];

/** Synthetic image: `paint` decides each pixel's RGBA. */
function image(width: number, height: number, paint: (x: number, y: number) => Rgba): PixelImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set(paint(x, y), (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const solid = (rgb: [number, number, number]): Rgba => [...rgb, 255];
const hexRgb = (hex: string): [number, number, number] => {
  const v = Number.parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
const names = (img: PixelImage) => detectColors(img).map((c) => c.name);

const NAVY = solid([31, 45, 77]);
const RED = solid([192, 40, 38]);
const BEIGE = solid([216, 199, 168]);
const WHITE = solid([248, 248, 246]);
const BLACK = solid([20, 20, 22]);
const CLEAR: Rgba = [0, 0, 0, 0];

describe('detectColors', () => {
  it('finds a solid navy garment', () => {
    const result = detectColors(image(60, 80, () => NAVY));
    expect(result).toEqual([{ name: 'navy', share: 1 }]);
  });

  it('finds both halves of a black and white garment', () => {
    const result = names(image(80, 80, (x) => (x < 40 ? WHITE : BLACK)));
    expect(result).toHaveLength(2);
    expect(result).toEqual(expect.arrayContaining(['white', 'black']));
  });

  it('ignores transparent pixels of a cutout', () => {
    // Opaque garment in the corner surrounded by a transparent background that has a red "colour" underneath.
    const img = image(80, 80, (x, y) => (x < 30 && y < 30 ? NAVY : [200, 30, 30, 0]));
    expect(names(img)).toEqual(['navy']);
  });

  it('ignores a plain background in an opaque photo', () => {
    const img = image(100, 120, (x, y) => (x >= 35 && x < 65 && y >= 40 && y < 80 ? RED : BEIGE));
    expect(names(img)).toEqual(['red']);
  });

  it('drops small specks below the threshold', () => {
    // 5% white specks on a cutout navy garment.
    const img = image(100, 100, (x, y) => {
      if (y >= 90) return CLEAR;
      return x < 5 ? WHITE : NAVY;
    });
    expect(names(img)).toEqual(['navy']);
  });

  it('separates black, grey and white by lightness', () => {
    expect(names(image(40, 40, () => BLACK))).toEqual(['black']);
    expect(names(image(40, 40, () => solid([140, 140, 140])))).toEqual(['grey']);
    expect(names(image(40, 40, () => WHITE))).toEqual(['white']);
  });

  it('returns at most three colors, sorted by share', () => {
    const palette = [NAVY, RED, WHITE, BLACK, solid([61, 122, 79])];
    // Stripes of decreasing width on a cutout so every stripe counts.
    const widths = [30, 25, 20, 15, 10];
    const img = image(100, 50, (x, y) => {
      if (y >= 45) return CLEAR;
      let edge = 0;
      for (let i = 0; i < widths.length; i += 1) {
        edge += widths[i] ?? 0;
        if (x < edge) return palette[i] ?? CLEAR;
      }
      return CLEAR;
    });
    const result = detectColors(img, { minShare: 0.05 });
    expect(result.map((c) => c.name)).toEqual(['navy', 'red', 'white']);
    expect(result[0]?.share).toBeGreaterThan(result[1]?.share ?? 1);
  });

  it('downsamples large images but still finds the colors', () => {
    const img = image(1200, 900, (x) => (x < 600 ? NAVY : RED));
    expect(names(img).sort()).toEqual(['navy', 'red']);
  });

  it('returns nothing for a fully transparent image', () => {
    expect(detectColors(image(20, 20, () => CLEAR))).toEqual([]);
  });
});

describe('classifyRgb', () => {
  it('maps every canonical swatch to itself', () => {
    for (const [name, hex] of Object.entries(COLOR_SWATCHES)) {
      expect(classifyRgb(...hexRgb(hex))).toBe(name);
    }
  });

  it('tells denim blue from navy', () => {
    expect(classifyRgb(70, 105, 160)).toBe('blue');
    expect(classifyRgb(28, 36, 64)).toBe('navy');
  });
});

describe('mergeDetectedColors', () => {
  it('keeps existing colors first and adds only missing detected ones', () => {
    expect(mergeDetectedColors(['teal', 'navy'], ['navy', 'white'])).toEqual(['teal', 'navy', 'white']);
  });
});
