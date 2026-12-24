import { describe, expect, it } from 'vitest';
import { outlineToCanvasPoints } from '../src/core/services/imageProcessing';

describe('outlineToCanvasPoints', () => {
  it('maps photo fractions into the output canvas of the cropped region', () => {
    const region = { x: 100, y: 50, width: 400, height: 200 };
    const size = { width: 200, height: 100 };
    const points = outlineToCanvasPoints(
      [
        { x: 0.1, y: 0.1 },
        { x: 0.5, y: 0.5 },
        { x: 0.3, y: 0.2 },
      ],
      1000,
      500,
      region,
      size,
    );
    expect(points).toEqual([
      { x: 0, y: 0 },
      { x: 200, y: 100 },
      { x: 100, y: 25 },
    ]);
  });

  it('is an identity scale when the region is the whole photo at full size', () => {
    const points = outlineToCanvasPoints([{ x: 0.25, y: 0.75 }], 800, 600, { x: 0, y: 0, width: 800, height: 600 }, {
      width: 800,
      height: 600,
    });
    expect(points).toEqual([{ x: 200, y: 450 }]);
  });
});
