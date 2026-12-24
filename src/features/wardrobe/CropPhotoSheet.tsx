import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { BlobImage } from '../../components/BlobImage';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { normalizeCrop, normalizeOutline, type CropRect, type OutlinePoint, type PhotoEdit } from '../../core/models/clothing';
import {
  FULL_CROP,
  moveCrop,
  outlinePathData,
  resizeCrop,
  thinPath,
  type CropEdges,
} from '../../core/services/cropGeometry';
import styles from './Wardrobe.module.css';

interface CropPhotoSheetProps {
  /** The untouched original photo; cropping is always redone from it. */
  source: Blob;
  initialCrop: CropRect | null;
  initialOutline: OutlinePoint[] | null;
  /** Receives the chosen box crop or traced outline (both null = whole photo). */
  onApply: (edit: PhotoEdit) => void;
  onClose: () => void;
}

interface Handle {
  name: string;
  label: string;
  edges: CropEdges;
}

const edge = (spec: Partial<CropEdges>): CropEdges => ({ left: false, right: false, top: false, bottom: false, ...spec });

const HANDLES: readonly Handle[] = [
  { name: 'nw', label: 'Top-left corner', edges: edge({ top: true, left: true }) },
  { name: 'n', label: 'Top edge', edges: edge({ top: true }) },
  { name: 'ne', label: 'Top-right corner', edges: edge({ top: true, right: true }) },
  { name: 'e', label: 'Right edge', edges: edge({ right: true }) },
  { name: 'se', label: 'Bottom-right corner', edges: edge({ bottom: true, right: true }) },
  { name: 's', label: 'Bottom edge', edges: edge({ bottom: true }) },
  { name: 'sw', label: 'Bottom-left corner', edges: edge({ bottom: true, left: true }) },
  { name: 'w', label: 'Left edge', edges: edge({ left: true }) },
];

interface Drag {
  pointerId: number;
  /** null = moving the whole box. */
  edges: CropEdges | null;
  startX: number;
  startY: number;
  startCrop: CropRect;
}

/** Keyboard step as a fraction of the photo (Shift = finer). */
const KEY_STEP = 0.02;
const FINE_KEY_STEP = 0.005;
/** Traced points closer together than this (photo fraction) are dropped. */
const TRACE_MIN_DISTANCE = 0.004;

type CropMode = 'box' | 'trace';

const MODES: readonly { value: CropMode; label: string }[] = [
  { value: 'box', label: 'Box' },
  { value: 'trace', label: 'Trace' },
];

const HINTS: Record<CropMode, string> = {
  box: 'Drag the box to move it. Drag a corner or edge to resize.',
  trace: 'Trace around the clothing with your finger. Lift to finish.',
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Manual crop. Box mode: drag the box to move it, drag its corners/edges to resize.
 * Trace mode: draw around the garment; outside the closed outline is dimmed. Nothing is changed until Done.
 */
export function CropPhotoSheet({ source, initialCrop, initialOutline, onApply, onClose }: CropPhotoSheetProps) {
  const [mode, setMode] = useState<CropMode>(() => (normalizeOutline(initialOutline) ? 'trace' : 'box'));
  const [crop, setCrop] = useState<CropRect>(initialCrop ?? FULL_CROP);
  const [outline, setOutline] = useState<OutlinePoint[] | null>(() => normalizeOutline(initialOutline));
  /** The open path while a finger is down; null when not drawing. */
  const [drawing, setDrawing] = useState<OutlinePoint[] | null>(null);
  const [traceTooSmall, setTraceTooSmall] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const traceRef = useRef<{ pointerId: number; points: OutlinePoint[] } | null>(null);

  const currentEdit: PhotoEdit = mode === 'trace' ? { crop: null, outline } : { crop: normalizeCrop(crop), outline: null };
  const initialNormalizedOutline = normalizeOutline(initialOutline);
  const initialEdit: PhotoEdit = initialNormalizedOutline
    ? { crop: null, outline: initialNormalizedOutline }
    : { crop: normalizeCrop(initialCrop), outline: null };
  const changed = JSON.stringify(currentEdit) !== JSON.stringify(initialEdit);
  const canApply = !loadFailed && (mode === 'box' || outline !== null);

  const framePoint = (event: PointerEvent<Element>): OutlinePoint | null => {
    const frame = frameRef.current;
    if (!frame) return null;
    const rect = frame.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return { x: clamp01((event.clientX - rect.left) / rect.width), y: clamp01((event.clientY - rect.top) / rect.height) };
  };

  const startTrace = (event: PointerEvent<SVGSVGElement>) => {
    const point = framePoint(event);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    traceRef.current = { pointerId: event.pointerId, points: [point] };
    setOutline(null);
    setTraceTooSmall(false);
    setDrawing([point]);
  };

  const extendTrace = (event: PointerEvent<SVGSVGElement>) => {
    const trace = traceRef.current;
    if (trace?.pointerId !== event.pointerId) return;
    const point = framePoint(event);
    if (!point) return;
    trace.points.push(point);
    setDrawing([...trace.points]);
  };

  const finishTrace = (event: PointerEvent<SVGSVGElement>) => {
    const trace = traceRef.current;
    if (trace?.pointerId !== event.pointerId) return;
    traceRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const finished = normalizeOutline(thinPath(trace.points, TRACE_MIN_DISTANCE));
    setDrawing(null);
    setOutline(finished);
    setTraceTooSmall(finished === null);
  };

  const clearTrace = () => {
    traceRef.current = null;
    setDrawing(null);
    setOutline(null);
    setTraceTooSmall(false);
  };

  const startDrag = (event: PointerEvent<HTMLElement>, edges: CropEdges | null) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, edges, startX: event.clientX, startY: event.clientY, startCrop: crop };
  };

  const moveDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const frame = frameRef.current;
    if (!drag || !frame || drag.pointerId !== event.pointerId) return;
    const rect = frame.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dx = (event.clientX - drag.startX) / rect.width;
    const dy = (event.clientY - drag.startY) / rect.height;
    setCrop(drag.edges ? resizeCrop(drag.startCrop, drag.edges, dx, dy) : moveCrop(drag.startCrop, dx, dy));
  };

  const endDrag = (event: PointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  // Arrow keys move the box; with Alt they grow/shrink it from the bottom-right corner.
  const handleKey = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? FINE_KEY_STEP : KEY_STEP;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const d = delta[event.key];
    if (!d) return;
    event.preventDefault();
    const [dx, dy] = d;
    setCrop((c) => (event.altKey ? resizeCrop(c, edge({ right: true, bottom: true }), dx, dy) : moveCrop(c, dx, dy)));
  };

  const requestClose = () => {
    if (changed && !window.confirm('Discard this crop?')) return;
    onClose();
  };

  const pct = (n: number) => `${(n * 100).toFixed(3)}%`;
  const box = { left: pct(crop.x), top: pct(crop.y), width: pct(crop.width), height: pct(crop.height) };

  const traceLabel = drawing
    ? 'Tracing the outline.'
    : outline
      ? 'Traced outline. Everything outside it will be removed.'
      : 'No outline traced yet.';
  const openPath = drawing ? outlinePathData(drawing, false) : '';
  const closedPath = outline ? outlinePathData(outline, true) : '';

  return (
    <Sheet
      title="Crop photo"
      onRequestClose={requestClose}
      headerAction={
        <Button onClick={() => onApply(currentEdit)} disabled={!canApply}>
          Done
        </Button>
      }
    >
      <div className={styles.cropper}>
        <div className={styles.cropModes} role="group" aria-label="Crop style">
          {MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              className={styles.cropMode}
              aria-pressed={mode === m.value}
              onClick={() => setMode(m.value)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className={styles.hint}>{HINTS[mode]}</p>
        {loadFailed ? (
          <p className={styles.error} role="alert">
            This photo can&rsquo;t be shown for cropping in this browser.
          </p>
        ) : (
          <div className={styles.cropFrame} ref={frameRef}>
            <BlobImage
              blob={source}
              alt="Photo being cropped"
              className={styles.cropImage}
              draggable={false}
              onError={() => setLoadFailed(true)}
            />
            {mode === 'box' ? (
              <>
                {/* Shade is clipped to the photo; the box and its handles are not, so edge handles stay full size. */}
                <div className={styles.cropShadeLayer} aria-hidden="true">
                  <div className={styles.cropShade} style={box} />
                </div>
                <div
                  className={styles.cropBox}
                  style={box}
                  role="group"
                  tabIndex={0}
                  aria-label="Crop area. Arrow keys move it; Alt plus arrow keys resize it."
                  onPointerDown={(e) => startDrag(e, null)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onKeyDown={handleKey}
                >
                  {HANDLES.map((handle) => (
                    <span
                      key={handle.name}
                      className={styles.cropHandle}
                      data-handle={handle.name}
                      aria-hidden="true"
                      title={handle.label}
                      onPointerDown={(e) => startDrag(e, handle.edges)}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                    />
                  ))}
                </div>
              </>
            ) : (
              <svg
                className={styles.traceLayer}
                viewBox="0 0 1 1"
                preserveAspectRatio="none"
                role="img"
                aria-label={traceLabel}
                onPointerDown={startTrace}
                onPointerMove={extendTrace}
                onPointerUp={finishTrace}
                onPointerCancel={finishTrace}
              >
                {outline && (
                  <>
                    <path d={`M0 0 H1 V1 H0 Z ${closedPath}`} fillRule="evenodd" fill="rgb(0 0 0 / 55%)" />
                    <path d={closedPath} className={styles.traceShadow} vectorEffect="non-scaling-stroke" />
                    <path d={closedPath} className={styles.traceLine} vectorEffect="non-scaling-stroke" />
                  </>
                )}
                {drawing && (
                  <>
                    <path d={openPath} className={styles.traceShadow} vectorEffect="non-scaling-stroke" />
                    <path d={openPath} className={styles.traceLine} vectorEffect="non-scaling-stroke" />
                  </>
                )}
              </svg>
            )}
          </div>
        )}
        {mode === 'trace' && traceTooSmall && (
          <p className={styles.hint} role="status">
            Trace all the way around the clothing.
          </p>
        )}
        {mode === 'box' ? (
          <Button variant="ghost" onClick={() => setCrop(FULL_CROP)} disabled={normalizeCrop(crop) === null}>
            Reset to whole photo
          </Button>
        ) : (
          <Button variant="ghost" onClick={clearTrace} disabled={outline === null && drawing === null && !traceTooSmall}>
            Clear
          </Button>
        )}
      </div>
    </Sheet>
  );
}
