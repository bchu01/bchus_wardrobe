import type { ReactNode } from 'react';
import type { ClothingItem } from '../../core/models/clothing';
import { groupBySlot, SLOT_LABELS } from '../../core/models/outfit';
import { ItemThumbnail } from '../wardrobe/ItemThumbnail';
import styles from './Outfits.module.css';

interface PiecesBySlotProps {
  pieces: ClothingItem[];
  /** Optional control rendered on each piece (e.g. a Remove button in the editor). */
  renderAction?: (item: ClothingItem) => ReactNode;
}

/** An outfit's pieces organized top-to-bottom by layer/role. */
export function PiecesBySlot({ pieces, renderAction }: PiecesBySlotProps) {
  return (
    <div className={styles.slots}>
      {groupBySlot(pieces).map((group) => (
        <section key={group.slot} aria-label={SLOT_LABELS[group.slot]}>
          <h3 className={styles.slotLabel}>{SLOT_LABELS[group.slot]}</h3>
          <ul className={styles.pieceRow}>
            {group.items.map((item) => (
              <li key={item.id} className={styles.piece}>
                <div className={styles.pieceMedia}>
                  <ItemThumbnail imageId={item.imageId} alt={item.name} />
                </div>
                <span className={styles.pieceName}>{item.name}</span>
                {renderAction?.(item)}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
