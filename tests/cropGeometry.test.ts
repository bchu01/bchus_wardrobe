import { describe, expect, it } from 'vitest';
import { MIN_CROP_FRACTION } from '../src/core/models/clothing';
import { moveCrop, outlinePathData, resizeCrop, thinPath, type CropEdges } from '../src/core/services/cropGeometry';

const box = { x: 0.2, y: 0.2, width: 0.5, height: 0.5 };
const edges = (spec: Partial<CropEdges>): CropEdges => ({ left: false, right: false, top: false, bottom: false, ...spec });

describe('moveCrop', () => {
  it('moves the box without changing its size', () => {
    const moved = moveCrop(box, 0.1, -0.1);
    expect(moved.x).toBeCloseTo(0.3);
    expect(moved.y).toBeCloseTo(0.1);
    expect(moved.width).toBe(0.5);
    expect(moved.height).toBe(0.5);
  });

  it('stops at the edges of the photo', () => {
    expect(moveCrop(box, 1, 1)).toEqual({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
    expect(moveCrop(box, -1, -1)).toEqual({ x: 0, y: 0, width: 0.5, height: 0.5 });
  });
});

describe('resizeCrop', () => {
  it('drags a corner, leaving the opposite corner in place', () => {
    const resized = resizeCrop(box, edges({ right: true, bottom: true }), 0.1, 0.2);
    expect(resized.x).toBe(0.2);
    expect(resized.y).toBe(0.2);
    expect(resized.width).toBeCloseTo(0.6);
    expect(resized.height).toBeCloseTo(0.7);
  });

  it('drags the top-left corner inward', () => {
    const resized = resizeCrop(box, edges({ left: true, top: true }), 0.1, 0.1);
    expect(resized.x).toBeCloseTo(0.3);
    expect(resized.width).toBeCloseTo(0.4);
    expect(resized.y).toBeCloseTo(0.3);
    expect(resized.height).toBeCloseTo(0.4);
  });

  it('only moves the edges the handle owns', () => {
    const resized = resizeCrop(box, edges({ left: true }), -0.1, 0.3);
    expect(resized.x).toBeCloseTo(0.1);
    expect(resized.width).toBeCloseTo(0.6);
    expect(resized.y).toBe(0.2);
    expect(resized.height).toBeCloseTo(0.5);
  });

  it('clamps to the photo border', () => {
    expect(resizeCrop(box, edges({ right: true, bottom: true }), 5, 5)).toEqual({ x: 0.2, y: 0.2, width: 0.8, height: 0.8 });
  });

  it('never shrinks below the minimum size or turns inside out', () => {
    const resized = resizeCrop(box, edges({ left: true, top: true }), 2, 2);
    expect(resized.width).toBeCloseTo(MIN_CROP_FRACTION);
    expect(resized.height).toBeCloseTo(MIN_CROP_FRACTION);
    expect(resized.x + resized.width).toBeCloseTo(0.7);
  });
});

describe('thinPath', () => {
  it('drops points too close to the last kept point', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 0.001, y: 0 },
      { x: 0.02, y: 0 },
      { x: 0.021, y: 0.001 },
      { x: 0.05, y: 0 },
    ];
    expect(thinPath(path, 0.01)).toEqual([
      { x: 0, y: 0 },
      { x: 0.02, y: 0 },
      { x: 0.05, y: 0 },
    ]);
  });
});

describe('outlinePathData', () => {
  it('builds an SVG path, optionally closed', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.25 },
    ];
    expect(outlinePathData(points, false)).toBe('M0.0000 0.0000 L0.5000 0.2500');
    expect(outlinePathData(points, true)).toBe('M0.0000 0.0000 L0.5000 0.2500 Z');
    expect(outlinePathData([], true)).toBe('');
  });
});
