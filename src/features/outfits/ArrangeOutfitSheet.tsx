import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useOutfitRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import type { ClothingItem, ItemId } from '../../core/models/clothing';
import {
  autoLayout,
  clampPiece,
  MAX_PIECE_WIDTH,
  MIN_PIECE_WIDTH,
  resolveLayout,
  type LayoutPiece,
  type Outfit,
} from '../../core/models/outfit';
import { OutfitNotFoundError, UnknownItemsError } from '../../core/storage/outfitRepository';
import { ItemThumbnail } from '../wardrobe/ItemThumbnail';
import { pieceBoxStyle } from './OutfitCollage';
import styles from './Outfits.module.css';

interface ArrangeOutfitSheetProps {
  outfit: Outfit;
  /** The outfit's pieces that still exist in the wardrobe. */
  pieces: ClothingItem[];
  onSaved: (outfit: Outfit) => void;
  onClose: () => void;
}

interface Drag {
  itemId: ItemId;
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
}

/** Movement (px) before a press counts as a drag rather than a tap. */
const DRAG_THRESHOLD = 4;
const SIZE_STEP = 1.15;
const NUDGE = 0.02;

/** Arrange the outfit's collage thumbnail: drag pieces, resize them and change which is on top. */
export function ArrangeOutfitSheet({ outfit, pieces, onSaved, onClose }: ArrangeOutfitSheetProps) {
  const repository = useOutfitRepository();
  const itemsById = useMemo(() => new Map(pieces.map((item) => [item.id, item])), [pieces]);
  const [layout, setLayout] = useState<LayoutPiece[]>(() => resolveLayout(outfit.itemIds, pieces, outfit.layout));
  /** True while the arrangement is the automatic one; saved as "no layout" so future pieces arrange themselves too. */
  const [isAuto, setIsAuto] = useState(!outfit.layout);
  const [selectedId, setSelectedId] = useState<ItemId | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);

  const selected = layout.find((p) => p.itemId === selectedId);
  const selectedItem = selectedId ? itemsById.get(selectedId) : undefined;
  const topZ = Math.max(0, ...layout.map((p) => p.z));

  const change = (itemId: ItemId, update: (piece: LayoutPiece) => LayoutPiece) => {
    setLayout((current) => current.map((p) => (p.itemId === itemId ? clampPiece(update(p)) : p)));
    setIsAuto(false);
    setDirty(true);
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>, piece: LayoutPiece) => {
    if (event.button !== 0 || dragRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      itemId: piece.itemId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: piece.x,
      originY: piece.y,
      moved: false,
    };
    setSelectedId(piece.itemId);
  };

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    const board = boardRef.current;
    if (!drag || !board || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    drag.moved = true;
    const rect = board.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    change(drag.itemId, (p) => ({ ...p, x: drag.originX + dx / rect.width, y: drag.originY + dy / rect.height }));
  };

  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, itemId: ItemId) => {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-NUDGE, 0],
      ArrowRight: [NUDGE, 0],
      ArrowUp: [0, -NUDGE],
      ArrowDown: [0, NUDGE],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    setSelectedId(itemId);
    change(itemId, (p) => ({ ...p, x: p.x + move[0], y: p.y + move[1] }));
  };

  const resize = (factor: number) => {
    if (selected) change(selected.itemId, (p) => ({ ...p, w: p.w * factor }));
  };

  const bringToFront = () => {
    if (selected) change(selected.itemId, (p) => ({ ...p, z: topZ + 1 }));
  };

  const reset = () => {
    setLayout(autoLayout(pieces));
    setIsAuto(true);
    setDirty(true);
  };

  const requestClose = () => {
    if (saving) return;
    if (dirty && !window.confirm('Discard your changes to this collage?')) return;
    onClose();
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await repository.updateOutfit(outfit.id, {
        name: outfit.name,
        itemIds: outfit.itemIds,
        tags: outfit.tags,
        notes: outfit.notes,
        layout: isAuto ? null : { pieces: layout },
      });
      onSaved(saved);
    } catch (cause) {
      console.error('Saving collage failed', cause);
      setError(
        cause instanceof OutfitNotFoundError
          ? 'This outfit was deleted, so the collage could not be saved.'
          : cause instanceof UnknownItemsError
            ? 'Some pieces were deleted from your wardrobe. Close and arrange the collage again.'
            : 'The collage could not be saved. Please try again.',
      );
      setSaving(false);
    }
  };

  return (
    <Sheet
      title="Arrange collage"
      onRequestClose={requestClose}
      headerAction={
        <Button onClick={() => void save()} disabled={!dirty || saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      }
    >
      <div className={styles.arrange}>
        <p className={styles.arrangeHint}>
          Drag pieces to move them. Tap a piece to resize it or bring it to the front.
        </p>
        <div
          ref={boardRef}
          className={`${styles.board} ${styles.arrangeBoard}`}
          data-size="large"
          onPointerDown={(event) => {
            // Tapping empty board space clears the selection.
            if (event.target === event.currentTarget) setSelectedId(null);
          }}
        >
          {layout.map((piece) => {
            const item = itemsById.get(piece.itemId);
            if (!item) return null;
            const isSelected = piece.itemId === selectedId;
            return (
              <button
                key={item.id}
                type="button"
                className={`${styles.boardPiece} ${styles.arrangePiece}`}
                style={pieceBoxStyle(piece)}
                aria-pressed={isSelected}
                aria-label={item.name}
                onPointerDown={(event) => onPointerDown(event, piece)}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onLostPointerCapture={endDrag}
                onClick={() => setSelectedId(piece.itemId)}
                onKeyDown={(event) => onKeyDown(event, piece.itemId)}
              >
                <ItemThumbnail imageId={item.imageId} alt="" />
              </button>
            );
          })}
        </div>

        <p className={styles.arrangeSelected} aria-live="polite">
          {selectedItem ? selectedItem.name : 'No piece selected'}
        </p>
        <div className={styles.arrangeControls} role="group" aria-label="Selected piece">
          <Button
            variant="secondary"
            disabled={!selected || selected.w <= MIN_PIECE_WIDTH}
            onClick={() => resize(1 / SIZE_STEP)}
          >
            Smaller
          </Button>
          <Button
            variant="secondary"
            disabled={!selected || selected.w >= MAX_PIECE_WIDTH}
            onClick={() => resize(SIZE_STEP)}
          >
            Larger
          </Button>
          <Button
            variant="secondary"
            disabled={!selected || (selected.z === topZ && layout.filter((p) => p.z === topZ).length === 1)}
            onClick={bringToFront}
          >
            Bring to front
          </Button>
        </div>
        <Button variant="ghost" block disabled={isAuto} onClick={reset}>
          Reset layout
        </Button>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
