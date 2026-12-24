import { useMemo, useState } from 'react';
import { useOutfitRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { CATEGORIES, CATEGORY_LABELS, parseTags, type Category, type ClothingItem, type ItemId } from '../../core/models/clothing';
import type { Outfit } from '../../core/models/outfit';
import { OutfitNotFoundError, UnknownItemsError } from '../../core/storage/outfitRepository';
import { ItemThumbnail } from '../wardrobe/ItemThumbnail';
import wardrobeStyles from '../wardrobe/Wardrobe.module.css';
import { resolvePieces } from './hooks';
import { PiecesBySlot } from './PiecesBySlot';
import styles from './Outfits.module.css';

interface OutfitEditorSheetProps {
  /** Omit to create a new outfit. */
  outfit?: Outfit;
  wardrobe: readonly ClothingItem[];
  onSaved: (outfit: Outfit) => void;
  onClose: () => void;
}

/** Compose an outfit: pick pieces from the wardrobe, see them grouped by layer, name and save. */
export function OutfitEditorSheet({ outfit, wardrobe, onSaved, onClose }: OutfitEditorSheetProps) {
  const repository = useOutfitRepository();
  const itemsById = useMemo(() => new Map(wardrobe.map((i) => [i.id, i])), [wardrobe]);

  const [itemIds, setItemIds] = useState<ItemId[]>(() => outfit?.itemIds.filter((id) => itemsById.has(id)) ?? []);
  const [name, setName] = useState(outfit?.name ?? '');
  const [tags, setTags] = useState(outfit?.tags.join(', ') ?? '');
  const [notes, setNotes] = useState(outfit?.notes ?? '');
  const [category, setCategory] = useState<Category | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pieces = resolvePieces(itemIds, itemsById);
  const presentCategories = CATEGORIES.filter((c) => wardrobe.some((i) => i.category === c));
  const pickable = category ? wardrobe.filter((i) => i.category === category) : wardrobe;
  const canSave = pieces.length > 0 && !saving && (outfit === undefined || dirty);

  const markDirty = () => setDirty(true);
  const toggle = (id: ItemId) => {
    setItemIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
    markDirty();
  };

  const requestClose = () => {
    if (saving) return;
    if (dirty && !window.confirm('Discard your changes to this outfit?')) return;
    onClose();
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    // Keep the collage arrangement for pieces that remain; newly added pieces are auto-placed when drawn.
    const draft = { name, itemIds, tags: parseTags(tags), notes, layout: outfit?.layout };
    try {
      onSaved(outfit ? await repository.updateOutfit(outfit.id, draft) : await repository.createOutfit(draft));
    } catch (cause) {
      console.error('Saving outfit failed', cause);
      setError(
        cause instanceof UnknownItemsError
          ? 'Some pieces were deleted from your wardrobe. Review the outfit and save again.'
          : cause instanceof OutfitNotFoundError
            ? 'This outfit was deleted, so the changes could not be saved.'
            : 'The outfit could not be saved. Please try again.',
      );
      setSaving(false);
    }
  };

  return (
    <Sheet
      title={outfit ? 'Edit outfit' : 'New outfit'}
      onRequestClose={requestClose}
      headerAction={
        <Button onClick={() => void save()} disabled={!canSave}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      }
    >
      <div className={styles.editor}>
        <section aria-labelledby="outfit-pieces">
          <h3 id="outfit-pieces" className={wardrobeStyles.label}>
            Pieces · {pieces.length}
          </h3>
          {pieces.length === 0 ? (
            <p className={styles.note}>Tap pieces below to add them to this outfit.</p>
          ) : (
            <PiecesBySlot
              pieces={pieces}
              renderAction={(item) => (
                <button
                  type="button"
                  className={styles.removePiece}
                  aria-label={`Remove ${item.name}`}
                  onClick={() => toggle(item.id)}
                >
                  ×
                </button>
              )}
            />
          )}
        </section>

        <label className={wardrobeStyles.field}>
          <span className={wardrobeStyles.label}>Name</span>
          <input
            className={wardrobeStyles.input}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              markDirty();
            }}
            placeholder="e.g. Friday dinner"
            autoComplete="off"
            enterKeyHint="done"
          />
        </label>

        <section aria-labelledby="outfit-picker" className={styles.picker}>
          <h3 id="outfit-picker" className={wardrobeStyles.label}>
            Add from wardrobe
          </h3>
          {presentCategories.length > 1 && (
            <div className={styles.pickerFilter} role="group" aria-label="Show category">
              <button type="button" className={styles.filterChip} aria-pressed={category === null} onClick={() => setCategory(null)}>
                All
              </button>
              {presentCategories.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={styles.filterChip}
                  aria-pressed={category === c}
                  onClick={() => setCategory(category === c ? null : c)}
                >
                  {CATEGORY_LABELS[c]}
                </button>
              ))}
            </div>
          )}
          <ul className={styles.pickerGrid}>
            {pickable.map((item) => {
              const selected = itemIds.includes(item.id);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={styles.pickerTile}
                    aria-pressed={selected}
                    aria-label={`${item.name}${selected ? ', in outfit' : ''}`}
                    onClick={() => toggle(item.id)}
                  >
                    <div className={styles.pickerMedia}>
                      <ItemThumbnail imageId={item.imageId} alt="" />
                      {selected && (
                        <span className={styles.check} aria-hidden="true">
                          ✓
                        </span>
                      )}
                    </div>
                    <span className={styles.pickerName}>{item.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <label className={wardrobeStyles.field}>
          <span className={wardrobeStyles.label}>Tags</span>
          <input
            className={wardrobeStyles.input}
            value={tags}
            onChange={(e) => {
              setTags(e.target.value);
              markDirty();
            }}
            placeholder="Separate with commas, e.g. work, summer"
            autoComplete="off"
            autoCapitalize="none"
          />
        </label>

        <label className={wardrobeStyles.field}>
          <span className={wardrobeStyles.label}>Notes</span>
          <textarea
            className={wardrobeStyles.input}
            rows={2}
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              markDirty();
            }}
          />
        </label>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
