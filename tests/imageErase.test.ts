import { describe, expect, it } from 'vitest';
import {
  cutoutRegion,
  editRegion,
  eraseToCanvasStrokes,
  paintEraseStrokes,
  type EraseContext,
} from '../src/core/services/imageProcessing';

describe('editRegion', () => {
  it('is the whole photo without a crop or outline', () => {
    expect(editRegion(1000, 500, { crop: null, outline: null })).toEqual({ x: 0, y: 0, width: 1000, height: 500 });
  });

  it('is the box crop in pixels', () => {
    expect(editRegion(1000, 500, { crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.4 }, outline: null })).toEqual({
      x: 100,
      y: 100,
      width: 500,
      height: 200,
    });
  });

  it('is the traced outline bounds, which win over the box crop', () => {
    const outline = [
      { x: 0.2, y: 0.1 },
      { x: 0.6, y: 0.1 },
      { x: 0.4, y: 0.9 },
    ];
    expect(editRegion(1000, 500, { crop: { x: 0, y: 0, width: 0.5, height: 0.5 }, outline })).toEqual({
      x: 200,
      y: 50,
      width: 400,
      height: 400,
    });
  });
});

describe('eraseToCanvasStrokes', () => {
  it('maps strokes through a box crop into the output canvas', () => {
    // 1000x500 photo, crop to x 100–500, y 50–250, output at half size (200x100).
    const region = editRegion(1000, 500, { crop: { x: 0.1, y: 0.1, width: 0.4, height: 0.4 }, outline: null });
    const strokes = eraseToCanvasStrokes(
      [
        {
          points: [
            { x: 0.1, y: 0.1 },
            { x: 0.3, y: 0.3 },
          ],
          size: 0.1, // 10% of the 500px shorter side = 50 photo px
        },
      ],
      1000,
      500,
      region,
      { width: 200, height: 100 },
    );
    expect(strokes).toEqual([
      {
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 50 },
        ],
        width: 25, // 50 photo px at half scale
      },
    ]);
  });

  it('maps strokes relative to the traced outline bounds', () => {
    const outline = [
      { x: 0.2, y: 0.1 },
      { x: 0.6, y: 0.1 },
      { x: 0.4, y: 0.9 },
    ];
    const region = editRegion(1000, 500, { crop: null, outline }); // x 200, y 50, 400x400
    const [stroke] = eraseToCanvasStrokes([{ points: [{ x: 0.4, y: 0.5 }], size: 0.04 }], 1000, 500, region, {
      width: 400,
      height: 400,
    });
    expect(stroke).toEqual({ points: [{ x: 200, y: 200 }], width: 20 });
  });

  it('never makes a brush thinner than one pixel', () => {
    const [stroke] = eraseToCanvasStrokes(
      [{ points: [{ x: 0.5, y: 0.5 }], size: 0.002 }],
      100,
      100,
      { x: 0, y: 0, width: 100, height: 100 },
      { width: 10, height: 10 },
    );
    expect(stroke?.width).toBe(1);
  });

  it('maps strokes onto a background-removal cutout', () => {
    // Crop region 200–600 x 100–400 of the photo, worked at half size (200x150); cutout box inside that.
    const region = cutoutRegion({ x: 200, y: 100, width: 400, height: 300 }, { width: 200, height: 150 }, {
      x: 50,
      y: 25,
      width: 100,
      height: 100,
    });
    expect(region).toEqual({ x: 300, y: 150, width: 200, height: 200 });
    const [stroke] = eraseToCanvasStrokes([{ points: [{ x: 0.4, y: 0.25 }], size: 0.1 }], 1000, 1000, region, {
      width: 100,
      height: 100,
    });
    // Photo (400, 250) is (100, 100) inside the cutout region; the cutout canvas is at half scale.
    expect(stroke).toEqual({ points: [{ x: 50, y: 50 }], width: 50 });
  });
});

/** Records drawing calls so the painting logic can be tested without a real canvas. */
class RecordingContext implements EraseContext {
  calls: string[] = [];
  globalCompositeOperation: GlobalCompositeOperation = 'source-over';
  lineCap: CanvasLineCap = 'butt';
  lineJoin: CanvasLineJoin = 'miter';
  lineWidth = 1;
  strokeStyle: string | CanvasGradient | CanvasPattern = '#fff';
  fillStyle: string | CanvasGradient | CanvasPattern = '#fff';
  save() {
    this.calls.push('save');
  }
  restore() {
    this.calls.push('restore');
  }
  beginPath() {
    this.calls.push('beginPath');
  }
  moveTo(x: number, y: number) {
    this.calls.push(`moveTo ${x} ${y}`);
  }
  lineTo(x: number, y: number) {
    this.calls.push(`lineTo ${x} ${y}`);
  }
  arc(x: number, y: number, radius: number) {
    this.calls.push(`arc ${x} ${y} ${radius}`);
  }
  fill() {
    this.calls.push(`fill ${this.globalCompositeOperation}`);
  }
  stroke() {
    this.calls.push(`stroke ${this.globalCompositeOperation} ${this.lineWidth} ${this.lineCap}`);
  }
}

describe('paintEraseStrokes', () => {
  it('cuts round-capped strokes and round dabs out of the canvas', () => {
    const context = new RecordingContext();
    paintEraseStrokes(context, [
      {
        points: [
          { x: 1, y: 2 },
          { x: 3, y: 4 },
        ],
        width: 10,
      },
      { points: [{ x: 5, y: 6 }], width: 8 },
      { points: [], width: 4 },
    ]);
    expect(context.calls).toEqual([
      'save',
      'beginPath',
      'moveTo 1 2',
      'lineTo 3 4',
      'stroke destination-out 10 round',
      'beginPath',
      'arc 5 6 4',
      'fill destination-out',
      'restore',
    ]);
  });
});
