import { useMemo, useState } from 'react';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import type { ClothingItem, ItemId } from '../../core/models/clothing';
import type { Outfit, OutfitId } from '../../core/models/outfit';
import { MAX_PLAN_NOTE_LENGTH } from '../../core/models/plan';
import { OutfitCollage } from '../outfits/OutfitCollage';
import { resolvePieces } from '../outfits/hooks';
import wardrobeStyles from '../wardrobe/Wardrobe.module.css';
import styles from './Plan.module.css';

interface PlanOutfitSheetProps {
  /** e.g. "Tuesday, Dec 29". */
  dayName: string;
  outfits: Outfit[];
  itemsById: ReadonlyMap<ItemId, ClothingItem>;
  initialOutfitId: OutfitId | null;
  initialNote: string;
  /** Resolves when saved; rejects with an error to show. */
  onSave: (outfitId: OutfitId, note: string) => Promise<void>;
  onClose: () => void;
}

/** Choose a saved outfit (and an optional note) for one day. */
export function PlanOutfitSheet({ dayName, outfits, itemsById, initialOutfitId, initialNote, onSave, onClose }: PlanOutfitSheetProps) {
  const known = initialOutfitId !== null && outfits.some((o) => o.id === initialOutfitId);
  const [selectedId, setSelectedId] = useState<OutfitId | null>(known ? initialOutfitId : null);
  const [note, setNote] = useState(initialNote);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? outfits.filter((o) => o.name.toLowerCase().includes(q)) : outfits;
  }, [outfits, query]);

  const save = async () => {
    if (selectedId === null) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(selectedId, note);
    } catch (cause) {
      console.error('Failed to save plan', cause);
      setError('This plan couldn’t be saved. The outfit may have been deleted — pick another and try again.');
      setSaving(false);
    }
  };

  return (
    <Sheet
      title={dayName}
      onRequestClose={onClose}
      headerAction={
        <Button onClick={() => void save()} disabled={selectedId === null || saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      }
    >
      <div className={styles.sheetBody}>
        <label className={wardrobeStyles.field}>
          <span className={wardrobeStyles.label}>Note (optional)</span>
          <input
            className={wardrobeStyles.input}
            value={note}
            maxLength={MAX_PLAN_NOTE_LENGTH}
            placeholder="Dinner with Sam"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>

        <section className={styles.pickerSection} aria-labelledby="plan-outfit-picker">
          <h3 id="plan-outfit-picker" className={wardrobeStyles.label}>
            Outfit
          </h3>
          {outfits.length > 1 && (
            <input
              type="search"
              className={styles.search}
              value={query}
              placeholder="Search outfits"
              aria-label="Search outfits by name"
              onChange={(event) => setQuery(event.target.value)}
            />
          )}
          {visible.length === 0 ? (
            <p className={styles.muted}>No outfits match “{query.trim()}”.</p>
          ) : (
            <ul className={styles.pickerGrid}>
              {visible.map((outfit) => {
                const selected = outfit.id === selectedId;
                return (
                  <li key={outfit.id}>
                    <button
                      type="button"
                      className={styles.pickerTile}
                      aria-pressed={selected}
                      aria-label={outfit.name}
                      onClick={() => setSelectedId(outfit.id)}
                    >
                      <span className={styles.pickerMedia}>
                        <OutfitCollage pieces={resolvePieces(outfit.itemIds, itemsById)} layout={outfit.layout} />
                        {selected && (
                          <span className={styles.check} aria-hidden="true">
                            ✓
                          </span>
                        )}
                      </span>
                      <span className={styles.pickerName}>{outfit.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
