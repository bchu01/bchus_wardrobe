import { MIN_CROP_FRACTION, type CropRect, type OutlinePoint } from '../models/clothing';

/** Which edges a drag handle moves. A corner moves two edges; the body (all false) moves the whole box. */
export interface CropEdges {
  left: boolean;
  right: boolean;
  top: boolean;
  bottom: boolean;
}

export const FULL_CROP: CropRect = { x: 0, y: 0, width: 1, height: 1 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Moves the whole box by (dx, dy) fractions, keeping its size and keeping it inside the photo. */
export function moveCrop(start: CropRect, dx: number, dy: number): CropRect {
  return {
    ...start,
    x: clamp(start.x + dx, 0, 1 - start.width),
    y: clamp(start.y + dy, 0, 1 - start.height),
  };
}

/**
 * Drags the given edges by (dx, dy) fractions. Edges stop at the photo's border and never get
 * closer than the minimum crop size, so the box can't flip inside out.
 */
export function resizeCrop(start: CropRect, edges: CropEdges, dx: number, dy: number): CropRect {
  let left = start.x;
  let right = start.x + start.width;
  let top = start.y;
  let bottom = start.y + start.height;
  if (edges.left) left = clamp(left + dx, 0, right - MIN_CROP_FRACTION);
  if (edges.right) right = clamp(right + dx, left + MIN_CROP_FRACTION, 1);
  if (edges.top) top = clamp(top + dy, 0, bottom - MIN_CROP_FRACTION);
  if (edges.bottom) bottom = clamp(bottom + dy, top + MIN_CROP_FRACTION, 1);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Drops points closer than `minDistance` to the previous kept point, so a slow finger doesn't add noise. */
export function thinPath(points: readonly OutlinePoint[], minDistance: number): OutlinePoint[] {
  const kept: OutlinePoint[] = [];
  for (const p of points) {
    const last = kept[kept.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= minDistance) kept.push(p);
  }
  return kept;
}

/** SVG path data for a polyline in a 0–1 viewBox; `close` adds the closing segment. */
export function outlinePathData(points: readonly OutlinePoint[], close: boolean): string {
  if (points.length === 0) return '';
  const body = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(4)} ${p.y.toFixed(4)}`).join(' ');
  return close ? `${body} Z` : body;
}
