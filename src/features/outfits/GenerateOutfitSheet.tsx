import { useMemo, useState } from 'react';
import { useOutfitRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import { MultiChoiceChips, toOptions } from '../../components/ChipGroup';
import { Sheet } from '../../components/Sheet';
import { SEASONS, type ClothingItem, type ItemId, type Season } from '../../core/models/clothing';
import type { Outfit } from '../../core/models/outfit';
import { generateOutfit, type GenerateResult, type MissingPiece } from '../../core/services/outfitGenerator';
import { UnknownItemsError } from '../../core/storage/outfitRepository';
import wardrobeStyles from '../wardrobe/Wardrobe.module.css';
import { PiecesBySlot } from './PiecesBySlot';
import styles from './Outfits.module.css';

const RECENT_LIMIT = 10;
const DEFAULT_NAME = 'Generated look';

interface GenerateOutfitSheetProps {
  wardrobe: readonly ClothingItem[];
  onSaved: (outfit: Outfit) => void;
  onClose: () => void;
}

interface Filters {
  seasons: Season[];
  styles: string[];
}

interface Generation {
  result: GenerateResult;
  /** Item ids of the last few results, newest last, to avoid showing the same look again. */
  recent: ItemId[][];
}

function nextGeneration(
  wardrobe: readonly ClothingItem[],
  filters: Filters,
  lockedIds: readonly ItemId[],
  excludeIds: readonly ItemId[],
  recent: readonly ItemId[][],
): Generation {
  const result = generateOutfit(wardrobe, { ...filters, lockedIds, excludeIds, recent }, Math.random);
  if (!result.ok) return { result, recent: [...recent] };
  return { result, recent: [...recent, result.items.map((i) => i.id)].slice(-RECENT_LIMIT) };
}

/** Randomly put together a look from owned pieces, with filters, locking and saving. */
export function GenerateOutfitSheet({ wardrobe, onSaved, onClose }: GenerateOutfitSheetProps) {
  const repository = useOutfitRepository();
  const [filters, setFilters] = useState<Filters>({ seasons: [], styles: [] });
  const [lockedIds, setLockedIds] = useState<ItemId[]>([]);
  const [excludeIds, setExcludeIds] = useState<ItemId[]>([]);
  const [generation, setGeneration] = useState<Generation>(() => nextGeneration(wardrobe, filters, [], [], []));
  const [name, setName] = useState(DEFAULT_NAME);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const styleOptions = useMemo(() => [...new Set(wardrobe.flatMap((i) => i.styles))].sort(), [wardrobe]);
  const ownedIds = useMemo(() => new Set(wardrobe.map((i) => i.id)), [wardrobe]);

  const { result } = generation;
  // Pieces deleted from the wardrobe while the sheet is open drop out of the look.
  const pieces = result.ok ? result.items.filter((i) => ownedIds.has(i.id)) : [];

  const regenerate = (next: { filters?: Filters; lockedIds?: ItemId[]; excludeIds?: ItemId[] } = {}) => {
    setError(null);
    setGeneration(
      nextGeneration(
        wardrobe,
        next.filters ?? filters,
        (next.lockedIds ?? lockedIds).filter((id) => ownedIds.has(id)),
        next.excludeIds ?? excludeIds,
        generation.recent,
      ),
    );
  };

  const changeFilters = (changed: Filters) => {
    setFilters(changed);
    regenerate({ filters: changed });
  };

  const toggleLock = (id: ItemId) =>
    setLockedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const exclude = (id: ItemId) => {
    const nextExcluded = [...excludeIds, id];
    const nextLocked = lockedIds.filter((x) => x !== id);
    setExcludeIds(nextExcluded);
    setLockedIds(nextLocked);
    regenerate({ excludeIds: nextExcluded, lockedIds: nextLocked });
  };

  const clearExcluded = () => {
    setExcludeIds([]);
    regenerate({ excludeIds: [] });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const outfit = await repository.createOutfit({
        name: name.trim() || DEFAULT_NAME,
        itemIds: pieces.map((i) => i.id),
        tags: ['generated'],
        notes: '',
      });
      onSaved(outfit);
    } catch (cause) {
      console.error('Saving generated outfit failed', cause);
      setError(
        cause instanceof UnknownItemsError
          ? 'Some pieces were deleted from your wardrobe. Shuffle and try again.'
          : 'The outfit could not be saved. Please try again.',
      );
      setSaving(false);
    }
  };

  return (
    <Sheet
      title="Generate outfit"
      onRequestClose={() => {
        if (!saving) onClose();
      }}
      headerAction={
        <Button onClick={() => void save()} disabled={pieces.length === 0 || saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      }
    >
      <div className={styles.editor}>
        <section aria-labelledby="generated-pieces" aria-live="polite">
          <h3 id="generated-pieces" className={wardrobeStyles.label}>
            {pieces.length > 0 ? `Pieces · ${pieces.length}` : 'Pieces'}
          </h3>
          {result.ok ? (
            <>
              <PiecesBySlot
                pieces={pieces}
                renderAction={(item) => {
                  const locked = lockedIds.includes(item.id);
                  return (
                    <div className={styles.generatedActions}>
                      <button
                        type="button"
                        className={styles.lockButton}
                        aria-pressed={locked}
                        aria-label={`${locked ? 'Unlock' : 'Lock'} ${item.name}`}
                        onClick={() => toggleLock(item.id)}
                      >
                        {locked ? 'Locked' : 'Lock'}
                      </button>
                      <button
                        type="button"
                        className={styles.excludeButton}
                        aria-label={`Don’t use ${item.name}`}
                        title="Don’t use this piece"
                        onClick={() => exclude(item.id)}
                      >
                        ×
                      </button>
                    </div>
                  );
                }}
              />
              {result.missing.length > 0 && <p className={styles.note}>{missingMessage(result.missing)}</p>}
              {result.repeated && <p className={styles.note}>That’s every combination these filters allow — it may repeat.</p>}
            </>
          ) : (
            <p className={styles.note} role="status">
              {failureMessage(result.reason)}
            </p>
          )}
        </section>

        <Button block onClick={() => regenerate()}>
          Shuffle
        </Button>
        {lockedIds.length > 0 && <p className={styles.note}>Locked pieces stay when you shuffle.</p>}

        <MultiChoiceChips
          legend="Season"
          options={toOptions(SEASONS)}
          value={filters.seasons}
          onChange={(seasons) => changeFilters({ ...filters, seasons })}
        />
        {styleOptions.length > 0 && (
          <MultiChoiceChips
            legend="Style"
            options={toOptions(styleOptions)}
            value={filters.styles}
            onChange={(chosen) => changeFilters({ ...filters, styles: chosen })}
          />
        )}

        {excludeIds.length > 0 && (
          <div className={styles.excludedRow}>
            <span className={styles.note}>
              {excludeIds.length} {excludeIds.length === 1 ? 'piece' : 'pieces'} left out
            </span>
            <Button variant="ghost" onClick={clearExcluded}>
              Use all again
            </Button>
          </div>
        )}

        <label className={wardrobeStyles.field}>
          <span className={wardrobeStyles.label}>Name</span>
          <input
            className={wardrobeStyles.input}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={DEFAULT_NAME}
            autoComplete="off"
            enterKeyHint="done"
          />
        </label>

        <Button variant="secondary" block onClick={() => void save()} disabled={pieces.length === 0 || saving}>
          {saving ? 'Saving…' : 'Save outfit'}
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

function failureMessage(reason: Extract<GenerateResult, { ok: false }>['reason']): string {
  switch (reason) {
    case 'empty-wardrobe':
      return 'Add some clothing to your wardrobe first.';
    case 'no-tops-or-bottoms':
      return 'Add at least a top or a pair of bottoms to your wardrobe to generate a look.';
    case 'nothing-matches-filters':
      return 'No tops or bottoms match these filters. Try fewer filters, or bring back pieces you left out.';
  }
}

function missingMessage(missing: readonly MissingPiece[]): string {
  return missing
    .map(({ category, cause }) => {
      const noun = category === 'tops' ? 'top' : 'bottoms';
      return cause === 'not-owned'
        ? `No ${noun} in your wardrobe yet, so this look has none.`
        : `No ${noun} match these filters, so this look has none.`;
    })
    .join(' ');
}
