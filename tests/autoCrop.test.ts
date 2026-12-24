import { describe, expect, it } from 'vitest';
import { cutOutBackground, type RgbaImage } from '../src/core/services/autoCrop';

type Rgb = [number, number, number];

/** Synthetic image: background color everywhere, `paint` decides per pixel. */
function image(width: number, height: number, paint: (x: number, y: number) => Rgb): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = paint(x, y);
      const o = (y * width + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  return { data, width, height };
}

const alphaAt = (img: RgbaImage, x: number, y: number) => img.data[(y * img.width + x) * 4 + 3];

const BG: Rgb = [235, 232, 225];
const SHIRT: Rgb = [40, 70, 120];
const inRect = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1;

describe('cutOutBackground', () => {
  it('crops to the subject (with padding) and makes the background transparent', () => {
    const src = image(100, 100, (x, y) => (inRect(x, y, 30, 20, 70, 80) ? SHIRT : BG));
    const result = cutOutBackground(src, { padding: 0.05 });
    if (!result.ok) throw new Error(result.reason);

    // Subject is 40×60; padding = 5% of 60 = 3px each side.
    expect(result.box).toEqual({ x: 27, y: 17, width: 46, height: 66 });
    expect(alphaAt(result.image, 0, 0)).toBe(0); // padding area is background
    expect(alphaAt(result.image, 23, 33)).toBe(255); // inside the shirt
  });

  it('keeps background-colored areas enclosed by the garment (e.g. a light print)', () => {
    const src = image(100, 100, (x, y) =>
      inRect(x, y, 45, 45, 55, 55) ? BG : inRect(x, y, 30, 20, 70, 80) ? SHIRT : BG,
    );
    const result = cutOutBackground(src, { padding: 0 });
    if (!result.ok) throw new Error(result.reason);
    expect(alphaAt(result.image, 50 - result.box.x, 50 - result.box.y)).toBe(255);
  });

  it('tolerates slight background noise and lighting variation', () => {
    const src = image(80, 80, (x, y) =>
      inRect(x, y, 20, 20, 60, 60) ? SHIRT : [BG[0] - ((x + y) % 15), BG[1] - (x % 10), BG[2] - (y % 12)],
    );
    const result = cutOutBackground(src);
    expect(result.ok).toBe(true);
  });

  it('refuses busy backgrounds instead of guessing', () => {
    const src = image(60, 60, (x, y) => ((x + y) % 2 === 0 ? [10, 10, 10] : [240, 240, 240]));
    expect(cutOutBackground(src)).toEqual({ ok: false, reason: 'busy-background' });
  });

  it('reports when there is no subject or no background', () => {
    expect(cutOutBackground(image(50, 50, () => BG))).toEqual({ ok: false, reason: 'no-subject' });
    // A 2px plain frame around a 400×400 photo: the subject covers 98% of it.
    const fills = image(400, 400, (x, y) => (x < 2 || y < 2 || x > 397 || y > 397 ? BG : SHIRT));
    expect(cutOutBackground(fills)).toEqual({ ok: false, reason: 'subject-fills-photo' });
  });
});
