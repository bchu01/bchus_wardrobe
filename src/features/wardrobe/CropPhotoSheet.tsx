import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { BlobImage } from '../../components/BlobImage';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { normalizeCrop, type CropRect } from '../../core/models/clothing';
import { FULL_CROP, moveCrop, resizeCrop, type CropEdges } from '../../core/services/cropGeometry';
import styles from './Wardrobe.module.css';

interface CropPhotoSheetProps {
  /** The untouched original photo; cropping is always redone from it. */
  source: Blob;
  initialCrop: CropRect | null;
  /** Receives the chosen crop, or null for the whole photo. */
  onApply: (crop: CropRect | null) => void;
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

/** Manual crop: drag the box to move it, drag its corners/edges to resize. Nothing is changed until Done. */
export function CropPhotoSheet({ source, initialCrop, onApply, onClose }: CropPhotoSheetProps) {
  const [crop, setCrop] = useState<CropRect>(initialCrop ?? FULL_CROP);
  const [loadFailed, setLoadFailed] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const changed = JSON.stringify(normalizeCrop(crop)) !== JSON.stringify(normalizeCrop(initialCrop));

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

  return (
    <Sheet
      title="Crop photo"
      onRequestClose={requestClose}
      headerAction={
        <Button onClick={() => onApply(normalizeCrop(crop))} disabled={loadFailed}>
          Done
        </Button>
      }
    >
      <div className={styles.cropper}>
        <p className={styles.hint}>Drag the box to move it. Drag a corner or edge to resize.</p>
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
          </div>
        )}
        <Button variant="ghost" onClick={() => setCrop(FULL_CROP)} disabled={normalizeCrop(crop) === null}>
          Reset to whole photo
        </Button>
      </div>
    </Sheet>
  );
}
