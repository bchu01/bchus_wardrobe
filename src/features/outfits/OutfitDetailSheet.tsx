import { useState } from 'react';
import { useOutfitRepository, useStylistFeedbackRepository } from '../../app/RepositoryContext';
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
  /** The user's 👍/👎 for this outfit after trying it, if any. */
  rating: OutfitRating | null;
  /** Called after the rating was saved or cleared. */
  onRated: (rating: OutfitRating | null) => void;
  onEdit: () => void;
  onDuplicated: (copy: Outfit) => void;
  onClose: () => void;
}

type OutfitRating = 'up' | 'down';

export function OutfitDetailSheet({ outfit, pieces, rating, onRated, onEdit, onDuplicated, onClose }: OutfitDetailSheetProps) {
  const repository = useOutfitRepository();
  const feedbackRepository = useStylistFeedbackRepository();
  const [rateBusy, setRateBusy] = useState(false);
  const [rateError, setRateError] = useState<string | null>(null);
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

  const rate = async (choice: OutfitRating) => {
    // Tapping the active choice clears the rating.
    const next = rating === choice ? null : choice;
    setRateBusy(true);
    setRateError(null);
    try {
      await feedbackRepository.rateOutfit({ id: outfit.id, itemIds: pieces.map((p) => p.id) }, next);
      onRated(next);
    } catch (cause) {
      console.error('Saving the outfit rating failed', cause);
      setRateError('Your rating couldn’t be saved. Please try again.');
    } finally {
      setRateBusy(false);
    }
  };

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

          {pieces.length > 0 && (
            <div className={styles.tried}>
              <div className={styles.triedRow} role="group" aria-label="Tried it?">
                <span className={styles.triedLabel}>Tried it?</span>
                <button
                  type="button"
                  className={styles.triedButton}
                  aria-pressed={rating === 'up'}
                  aria-label={rating === 'up' ? 'Loved it (tap to clear)' : 'Loved it'}
                  disabled={rateBusy}
                  onClick={() => void rate('up')}
                >
                  <span aria-hidden="true">👍</span> Loved it
                </button>
                <button
                  type="button"
                  className={styles.triedButton}
                  aria-pressed={rating === 'down'}
                  aria-label={rating === 'down' ? 'Not for me (tap to clear)' : 'Not for me'}
                  disabled={rateBusy}
                  onClick={() => void rate('down')}
                >
                  <span aria-hidden="true">👎</span> Not for me
                </button>
              </div>
              <p className={styles.triedHint}>Ratings teach Style me what you like.</p>
              {rateError && (
                <p className={styles.error} role="alert">
                  {rateError}
                </p>
              )}
            </div>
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
