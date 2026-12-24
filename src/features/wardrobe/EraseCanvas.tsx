import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { CropRect, EraseStroke, OutlinePoint } from '../../core/models/clothing';
import {
  editRegion,
  eraseToCanvasStrokes,
  fitWithin,
  loadPreviewCanvas,
  outlineToCanvasPoints,
  paintEraseStrokes,
} from '../../core/services/imageProcessing';
import styles from './Wardrobe.module.css';

/** Decoded preview resolution; enough detail to aim the brush without holding the full photo in memory. */
const PREVIEW_MAX_EDGE = 2048;
/** On-screen canvas resolution; redrawn on every brush move, so kept modest. */
const CANVAS_MAX_EDGE = 1200;

interface EraseCanvasProps {
  /** The untouched original photo. */
  source: Blob;
  /** The crop or traced outline in effect; the canvas shows only that part (outline wins). */
  crop: CropRect | null;
  outline: OutlinePoint[] | null;
  strokes: readonly EraseStroke[];
  /** Brush diameter as a fraction of the visible area's shorter side. */
  brush: number;
  /** False when no more strokes may be added. */
  canPaint: boolean;
  onStroke: (stroke: EraseStroke) => void;
  /** Must be stable (e.g. from useCallback): it is an effect dependency. */
  onLoadError: () => void;
}

interface ActiveStroke {
  pointerId: number;
  stroke: EraseStroke;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Shows the cropped/traced photo with erased areas transparent over a checkerboard, and paints new
 * eraser strokes live under the finger or mouse. Strokes are reported in original-photo fractions.
 */
export function EraseCanvas({ source, crop, outline, strokes, brush, canPaint, onStroke, onLoadError }: EraseCanvasProps) {
  const [preview, setPreview] = useState<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef<ActiveStroke | null>(null);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadPreviewCanvas(source, PREVIEW_MAX_EDGE).then(
      (canvas) => {
        if (!cancelled) setPreview(canvas);
      },
      (error: unknown) => {
        console.error('Erase preview failed', error);
        if (!cancelled) onLoadError();
      },
    );
    return () => {
      cancelled = true;
    };
  }, [source, onLoadError]);

  const region = preview ? editRegion(preview.width, preview.height, { crop, outline }) : null;
  const size = region ? fitWithin(region.width, region.height, CANVAS_MAX_EDGE) : null;

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !preview) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const shown = editRegion(preview.width, preview.height, { crop, outline });
    const out = fitWithin(shown.width, shown.height, CANVAS_MAX_EDGE);
    context.clearRect(0, 0, out.width, out.height);
    context.save();
    if (outline && outline.length > 0) {
      const path = new Path2D();
      outlineToCanvasPoints(outline, preview.width, preview.height, shown, out).forEach((p, i) => {
        if (i === 0) path.moveTo(p.x, p.y);
        else path.lineTo(p.x, p.y);
      });
      path.closePath();
      context.clip(path);
    }
    context.drawImage(preview, shown.x, shown.y, shown.width, shown.height, 0, 0, out.width, out.height);
    context.restore();
    const active = activeRef.current?.stroke;
    const all = active ? [...strokes, active] : strokes;
    paintEraseStrokes(context, eraseToCanvasStrokes(all, preview.width, preview.height, shown, out));
  }, [preview, crop, outline, strokes]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const scheduleDraw = () => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      draw();
    });
  };

  /** Pointer position as a fraction of the original photo. */
  const photoPoint = (event: PointerEvent<HTMLCanvasElement>): OutlinePoint | null => {
    if (!preview || !region) return null;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const fx = clamp01((event.clientX - rect.left) / rect.width);
    const fy = clamp01((event.clientY - rect.top) / rect.height);
    return {
      x: (region.x + fx * region.width) / preview.width,
      y: (region.y + fy * region.height) / preview.height,
    };
  };

  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!canPaint || !preview || !region) return;
    const point = photoPoint(event);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    // Brush is relative to what is on screen; stored relative to the whole photo's shorter side.
    const brushSize = (brush * Math.min(region.width, region.height)) / Math.min(preview.width, preview.height);
    activeRef.current = { pointerId: event.pointerId, stroke: { points: [point], size: brushSize } };
    scheduleDraw();
  };

  const extend = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = activeRef.current;
    if (active?.pointerId !== event.pointerId) return;
    const point = photoPoint(event);
    if (!point) return;
    active.stroke.points.push(point);
    scheduleDraw();
  };

  const finish = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = activeRef.current;
    if (active?.pointerId !== event.pointerId) return;
    activeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    onStroke(active.stroke);
  };

  if (!preview || !size) {
    return <p className={styles.hint}>Preparing photo…</p>;
  }

  const count = strokes.length;
  return (
    <canvas
      ref={canvasRef}
      className={styles.eraseCanvas}
      width={size.width}
      height={size.height}
      // Fill the available width, capped so the whole photo fits in 60% of the viewport height (keeps aspect).
      style={{ width: `min(100%, calc(60svh * ${size.width / size.height}))` }}
      role="img"
      aria-label={`Photo for erasing. ${count === 0 ? 'Nothing erased yet.' : `${count} ${count === 1 ? 'area' : 'areas'} erased.`}`}
      onPointerDown={start}
      onPointerMove={extend}
      onPointerUp={finish}
      onPointerCancel={finish}
    />
  );
}
