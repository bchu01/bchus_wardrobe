import { useState } from 'react';
import { useOutfitRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import type { ClothingItem } from '../../core/models/clothing';
import type { Outfit } from '../../core/models/outfit';
import { ArrangeOutfitSheet } from './ArrangeOutfitSheet';
import { OutfitCollage } from './OutfitCollage';
import { PiecesBySlot } from './PiecesBySlot';
import styles from './Outfits.module.css';

interface OutfitDetailSheetProps {
  outfit: Outfit;
  pieces: ClothingItem[];
  onEdit: () => void;
  onDuplicated: (copy: Outfit) => void;
  onClose: () => void;
}

export function OutfitDetailSheet({ outfit, pieces, onEdit, onDuplicated, onClose }: OutfitDetailSheetProps) {
  const repository = useOutfitRepository();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [arranging, setArranging] = useState(false);

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      console.error(failure, cause);
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  const duplicate = () =>
    run(async () => onDuplicated(await repository.duplicateOutfit(outfit.id)), 'The outfit could not be duplicated.');

  const remove = () => {
    if (!window.confirm(`Delete “${outfit.name}”? Your clothing items are not affected.`)) return;
    void run(async () => {
      await repository.deleteOutfit(outfit.id);
      onClose();
    }, 'The outfit could not be deleted.');
  };

  return (
    <>
      <Sheet
        title={outfit.name}
        closeLabel="Done"
        onRequestClose={onClose}
        headerAction={
          <Button variant="ghost" onClick={onEdit}>
            Edit
          </Button>
        }
      >
        <div className={styles.detail}>
          {pieces.length === 0 ? (
            <p className={styles.note}>This outfit has no pieces left. Edit it to add some, or delete it.</p>
          ) : (
            <>
              <div className={styles.detailCollage}>
                <OutfitCollage pieces={pieces} layout={outfit.layout} size="large" />
                <Button variant="secondary" block disabled={busy} onClick={() => setArranging(true)}>
                  Arrange collage
                </Button>
              </div>
              <PiecesBySlot pieces={pieces} />
            </>
          )}

          {(outfit.tags.length > 0 || outfit.notes) && (
            <dl className={styles.meta}>
              {outfit.tags.length > 0 && (
                <div>
                  <dt>Tags</dt>
                  <dd>{outfit.tags.join(', ')}</dd>
                </div>
              )}
              {outfit.notes && (
                <div>
                  <dt>Notes</dt>
                  <dd>{outfit.notes}</dd>
                </div>
              )}
            </dl>
          )}

          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <div className={styles.actions}>
            <Button variant="secondary" block disabled={busy} onClick={() => void duplicate()}>
              Duplicate
            </Button>
            <Button variant="danger" block disabled={busy} onClick={remove}>
              Delete outfit
            </Button>
          </div>
        </div>
      </Sheet>
      {arranging && (
        <ArrangeOutfitSheet
          outfit={outfit}
          pieces={pieces}
          onSaved={() => setArranging(false)}
          onClose={() => setArranging(false)}
        />
      )}
    </>
  );
}
