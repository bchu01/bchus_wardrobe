/**
 * Automatic background removal + crop for clothing photos taken on a fairly plain background
 * (bed, floor, wall, table). Pure pixel logic — no DOM, no network — so it runs offline and is unit-tested.
 *
 * Method: estimate the background color from the image border, flood-fill everything connected
 * to the border that is close to that color, make it transparent, then crop to what remains.
 * Background-colored areas fully enclosed by the garment are kept (they are part of the garment).
 * Busy backgrounds are detected and left untouched (returns null) rather than producing a bad cutout.
 */

export interface RgbaImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type CutoutFailure = 'busy-background' | 'no-subject' | 'subject-fills-photo';

export type CutoutResult = { ok: true; image: RgbaImage; box: Box } | { ok: false; reason: CutoutFailure };

export interface CutoutOptions {
  /** Max RGB distance from the background color still treated as background. */
  tolerance?: number;
  /** Fraction of border pixels that must match the background color. */
  minBorderAgreement?: number;
  /** Padding around the subject, as a fraction of its larger side. */
  padding?: number;
}

const DEFAULTS: Required<CutoutOptions> = { tolerance: 42, minBorderAgreement: 0.6, padding: 0.04 };

export function cutOutBackground(src: RgbaImage, options: CutoutOptions = {}): CutoutResult {
  const { tolerance, minBorderAgreement, padding } = { ...DEFAULTS, ...options };
  const { width, height, data } = src;
  const total = width * height;
  const tol2 = tolerance * tolerance;

  const border = borderIndices(width, height);
  const bg = medianColor(data, border);
  const near = (i: number) => {
    const o = i * 4;
    const dr = (data[o] ?? 0) - bg[0];
    const dg = (data[o + 1] ?? 0) - bg[1];
    const db = (data[o + 2] ?? 0) - bg[2];
    return dr * dr + dg * dg + db * db <= tol2;
  };

  let agreeing = 0;
  for (const i of border) if (near(i)) agreeing += 1;
  if (agreeing / border.length < minBorderAgreement) return { ok: false, reason: 'busy-background' };

  // Flood fill from border pixels that look like background.
  const background = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  for (const i of border) {
    if (!background[i] && near(i)) {
      background[i] = 1;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = (queue[head++] ?? 0);
    const x = i % width;
    const visit = (n: number) => {
      if (!background[n] && near(n)) {
        background[n] = 1;
        queue[tail++] = n;
      }
    };
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < total - width) visit(i + width);
  }

  // Bounding box of the subject.
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let subject = 0;
  for (let i = 0; i < total; i += 1) {
    if (background[i]) continue;
    subject += 1;
    const x = i % width;
    const y = (i - x) / width;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const ratio = subject / total;
  if (ratio < 0.02) return { ok: false, reason: 'no-subject' };
  if (ratio > 0.97) return { ok: false, reason: 'subject-fills-photo' };

  const pad = Math.round(Math.max(maxX - minX + 1, maxY - minY + 1) * padding);
  const box: Box = {
    x: Math.max(0, minX - pad),
    y: Math.max(0, minY - pad),
    width: 0,
    height: 0,
  };
  box.width = Math.min(width, maxX + pad + 1) - box.x;
  box.height = Math.min(height, maxY + pad + 1) - box.y;

  // Copy the box out; background → transparent; subject pixels touching background get a soft edge.
  const out = new Uint8ClampedArray(box.width * box.height * 4);
  for (let y = 0; y < box.height; y += 1) {
    for (let x = 0; x < box.width; x += 1) {
      const sx = box.x + x;
      const sy = box.y + y;
      const si = sy * width + sx;
      const so = si * 4;
      const o = (y * box.width + x) * 4;
      out[o] = (data[so] ?? 0);
      out[o + 1] = (data[so + 1] ?? 0);
      out[o + 2] = (data[so + 2] ?? 0);
      if (background[si]) {
        out[o + 3] = 0;
      } else {
        const edge =
          (sx > 0 && background[si - 1]) ||
          (sx < width - 1 && background[si + 1]) ||
          (sy > 0 && background[si - width]) ||
          (sy < height - 1 && background[si + width]);
        out[o + 3] = edge ? Math.round((data[so + 3] ?? 0) * 0.6) : (data[so + 3] ?? 0);
      }
    }
  }

  return { ok: true, image: { data: out, width: box.width, height: box.height }, box };
}

export const CUTOUT_FAILURE_MESSAGES: Record<CutoutFailure, string> = {
  'busy-background': 'The background is too busy to remove automatically, so the full photo was kept. A plain surface works best.',
  'no-subject': 'No clothing was found against the background, so the full photo was kept.',
  'subject-fills-photo': 'The clothing fills the whole photo, so there was no background to remove.',
};

/** Indices of pixels in a 2px-wide frame around the image. */
function borderIndices(width: number, height: number): number[] {
  const depth = Math.min(2, Math.floor(Math.min(width, height) / 2));
  const indices: number[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x < depth || y < depth || x >= width - depth || y >= height - depth) indices.push(y * width + x);
    }
  }
  return indices;
}

function medianColor(data: Uint8ClampedArray, indices: number[]): [number, number, number] {
  const channel = (c: number) => {
    const values = indices.map((i) => (data[i * 4 + c] ?? 0)).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] ?? 0;
  };
  return [channel(0), channel(1), channel(2)];
}
