import type { CSSProperties } from 'react';
import type { ClothingItem } from '../../core/models/clothing';
import { BOARD_ASPECT, resolveLayout, type LayoutPiece, type OutfitLayout } from '../../core/models/outfit';
import { ItemThumbnail } from '../wardrobe/ItemThumbnail';
import styles from './Outfits.module.css';

/** Absolute position of a piece's (square) box on the 3:4 board, from its center/width fractions. */
export function pieceBoxStyle(piece: LayoutPiece): CSSProperties {
  const height = piece.w * BOARD_ASPECT; // square box: width fraction of board width → fraction of board height
  return {
    left: `${(piece.x - piece.w / 2) * 100}%`,
    top: `${(piece.y - height / 2) * 100}%`,
    width: `${piece.w * 100}%`,
    height: `${height * 100}%`,
    zIndex: piece.z,
  };
}

interface OutfitCollageProps {
  pieces: ClothingItem[];
  layout?: OutfitLayout | null;
  /** 'large' for the outfit detail view. */
  size?: 'card' | 'large';
}

/**
 * The outfit's thumbnail: its pieces laid out together on one board like a flat-lay photo. Uses the saved
 * arrangement where there is one (new pieces are auto-placed), otherwise an automatic head-to-toe arrangement.
 * An honest empty tile when an outfit has no pieces left.
 */
export function OutfitCollage({ pieces, layout, size = 'card' }: OutfitCollageProps) {
  if (pieces.length === 0) return <div className={styles.collageEmpty}>No pieces</div>;
  const itemsById = new Map(pieces.map((item) => [item.id, item]));
  const placed = resolveLayout(
    pieces.map((p) => p.id),
    pieces,
    layout,
  );
  return (
    <div className={styles.board} data-size={size}>
      {placed.map((piece) => {
        const item = itemsById.get(piece.itemId);
        if (!item) return null;
        return (
          <div key={item.id} className={styles.boardPiece} style={pieceBoxStyle(piece)}>
            <ItemThumbnail imageId={item.imageId} alt={item.name} />
          </div>
        );
      })}
    </div>
  );
}
