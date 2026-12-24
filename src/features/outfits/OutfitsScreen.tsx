import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStylistFeedbackRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import type { ClothingItem, ItemId } from '../../core/models/clothing';
import type { Outfit, OutfitId } from '../../core/models/outfit';
import { useWardrobeItems } from '../wardrobe/hooks';
import { OutfitCollage } from './OutfitCollage';
import { OutfitDetailSheet } from './OutfitDetailSheet';
import { OutfitEditorSheet } from './OutfitEditorSheet';
import { GenerateOutfitSheet } from './GenerateOutfitSheet';
import { StyleMeSheet } from './StyleMeSheet';
import { resolvePieces, useOutfits } from './hooks';
import wardrobeStyles from '../wardrobe/Wardrobe.module.css';
import styles from './Outfits.module.css';

type EditorState = { mode: 'closed' } | { mode: 'create' } | { mode: 'edit'; outfit: Outfit };

export function OutfitsScreen({ onGoToWardrobe }: { onGoToWardrobe: () => void }) {
  const outfits = useOutfits();
  const items = useWardrobeItems();
  const [selectedId, setSelectedId] = useState<OutfitId | null>(null);
  const [editor, setEditor] = useState<EditorState>({ mode: 'closed' });
  const [generating, setGenerating] = useState(false);
  const [styling, setStyling] = useState(false);
  const feedbackRepository = useStylistFeedbackRepository();
  const [ratings, setRatings] = useState<ReadonlyMap<OutfitId, 'up' | 'down'>>(new Map());

  const loadRatings = useCallback(
    () =>
      feedbackRepository.listOutfitRatings().then(setRatings, (cause: unknown) => {
        // Badges are a convenience; outfits still work without them.
        console.error('Loading outfit ratings failed', cause);
      }),
    [feedbackRepository],
  );

  useEffect(() => {
    void loadRatings();
  }, [loadRatings]);

  const itemsById = useMemo(
    () => new Map<ItemId, ClothingItem>(items.status === 'ready' ? items.data.map((i) => [i.id, i]) : []),
    [items],
  );

  const loading = outfits.status === 'loading' || items.status === 'loading';
  const failed = outfits.status === 'error' || items.status === 'error';
  const ready = outfits.status === 'ready' && items.status === 'ready';
  const hasItems = items.status === 'ready' && items.data.length > 0;
  const list = outfits.status === 'ready' ? outfits.data : [];
  const selected = list.find((o) => o.id === selectedId);

  return (
    <section className={wardrobeStyles.screen} aria-labelledby="outfits-title">
      <header className={`${wardrobeStyles.header} ${styles.outfitsHeader}`}>
        <div>
          <h1 id="outfits-title" className={wardrobeStyles.title}>
            Outfits
          </h1>
          {list.length > 0 && (
            <p className={wardrobeStyles.subtitle}>
              {list.length} {list.length === 1 ? 'look' : 'looks'}
            </p>
          )}
        </div>
        {ready && hasItems && list.length > 0 && (
          <div className={`${styles.headerActions} ${styles.headerActionsCompact}`}>
            <Button variant="secondary" onClick={() => setStyling(true)}>
              Style me
            </Button>
            <Button variant="secondary" onClick={() => setGenerating(true)}>
              Generate
            </Button>
            <Button onClick={() => setEditor({ mode: 'create' })}>Create</Button>
          </div>
        )}
      </header>

      {loading && <p className={wardrobeStyles.message}>Loading outfits…</p>}
      {failed && (
        <div className={wardrobeStyles.message} role="alert">
          <p>Your outfits couldn’t be loaded from this device’s storage.</p>
          <Button variant="secondary" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </div>
      )}

      {ready && list.length === 0 && (
        <div className={wardrobeStyles.empty}>
          <h2 className={wardrobeStyles.emptyTitle}>{hasItems ? 'Put a look together' : 'Add clothing first'}</h2>
          <p className={wardrobeStyles.emptyText}>
            {hasItems
              ? 'Pick pieces from your wardrobe and save the combination to wear again.'
              : 'Outfits are made from pieces in your wardrobe.'}
          </p>
          {hasItems ? (
            <div className={styles.emptyActions}>
              <Button onClick={() => setEditor({ mode: 'create' })}>Create outfit</Button>
              <Button variant="secondary" onClick={() => setGenerating(true)}>
                Generate one
              </Button>
              <Button variant="secondary" onClick={() => setStyling(true)}>
                Style me
              </Button>
            </div>
          ) : (
            <Button onClick={onGoToWardrobe}>Go to wardrobe</Button>
          )}
        </div>
      )}

      {ready && list.length > 0 && (
        <ul className={styles.list}>
          {list.map((outfit) => (
            <li key={outfit.id}>
              <OutfitCard
                outfit={outfit}
                pieces={resolvePieces(outfit.itemIds, itemsById)}
                rating={ratings.get(outfit.id) ?? null}
                onOpen={() => setSelectedId(outfit.id)}
              />
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <OutfitDetailSheet
          outfit={selected}
          rating={ratings.get(selected.id) ?? null}
          onRated={(rating) =>
            setRatings((current) => {
              const next = new Map(current);
              if (rating) next.set(selected.id, rating);
              else next.delete(selected.id);
              return next;
            })
          }
          pieces={resolvePieces(selected.itemIds, itemsById)}
          onEdit={() => setEditor({ mode: 'edit', outfit: selected })}
          onDuplicated={(copy) => setSelectedId(copy.id)}
          onClose={() => {
            setSelectedId(null);
            void loadRatings();
          }}
        />
      )}
      {editor.mode !== 'closed' && items.status === 'ready' && (
        <OutfitEditorSheet
          outfit={editor.mode === 'edit' ? editor.outfit : undefined}
          wardrobe={items.data}
          onSaved={(saved) => {
            setEditor({ mode: 'closed' });
            setSelectedId(saved.id);
          }}
          onClose={() => setEditor({ mode: 'closed' })}
        />
      )}
      {generating && items.status === 'ready' && (
        <GenerateOutfitSheet
          wardrobe={items.data}
          onSaved={(saved) => {
            setGenerating(false);
            setSelectedId(saved.id);
          }}
          onClose={() => setGenerating(false)}
        />
      )}
      {styling && items.status === 'ready' && (
        <StyleMeSheet
          wardrobe={items.data}
          onSaved={(saved) => {
            setStyling(false);
            setSelectedId(saved.id);
          }}
          onClose={() => setStyling(false)}
        />
      )}
    </section>
  );
}

interface OutfitCardProps {
  outfit: Outfit;
  pieces: ClothingItem[];
  rating: 'up' | 'down' | null;
  onOpen: () => void;
}

function OutfitCard({ outfit, pieces, rating, onOpen }: OutfitCardProps) {
  return (
    <button type="button" className={styles.card} onClick={onOpen}>
      <span className={styles.cardMedia}>
        <OutfitCollage pieces={pieces} layout={outfit.layout} />
        {rating && (
          <span className={styles.ratingBadge} role="img" aria-label={rating === 'up' ? 'You loved it' : 'Not for you'}>
            {rating === 'up' ? '👍' : '👎'}
          </span>
        )}
      </span>
      <span className={styles.cardName}>{outfit.name}</span>
      <span className={styles.cardMeta}>
        {pieces.length} {pieces.length === 1 ? 'piece' : 'pieces'}
      </span>
    </button>
  );
}
