import { useMemo, useState } from 'react';
import { Button } from '../../components/Button';
import type { ClothingItem, ItemId } from '../../core/models/clothing';
import { groupBySlot, type Outfit, type OutfitId } from '../../core/models/outfit';
import { ItemThumbnail } from '../wardrobe/ItemThumbnail';
import { useWardrobeItems } from '../wardrobe/hooks';
import { OutfitDetailSheet } from './OutfitDetailSheet';
import { OutfitEditorSheet } from './OutfitEditorSheet';
import { GenerateOutfitSheet } from './GenerateOutfitSheet';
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
      <header className={wardrobeStyles.header}>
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
          <div className={styles.headerActions}>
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
              <OutfitCard outfit={outfit} pieces={resolvePieces(outfit.itemIds, itemsById)} onOpen={() => setSelectedId(outfit.id)} />
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <OutfitDetailSheet
          outfit={selected}
          pieces={resolvePieces(selected.itemIds, itemsById)}
          onEdit={() => setEditor({ mode: 'edit', outfit: selected })}
          onDuplicated={(copy) => setSelectedId(copy.id)}
          onClose={() => setSelectedId(null)}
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
    </section>
  );
}

function OutfitCard({ outfit, pieces, onOpen }: { outfit: Outfit; pieces: ClothingItem[]; onOpen: () => void }) {
  return (
    <button type="button" className={styles.card} onClick={onOpen}>
      <OutfitCollage pieces={pieces} />
      <span className={styles.cardName}>{outfit.name}</span>
      <span className={styles.cardMeta}>
        {pieces.length} {pieces.length === 1 ? 'piece' : 'pieces'}
      </span>
    </button>
  );
}

/** Up to four thumbnails in a 2×2 grid; an honest empty tile when an outfit has no pieces left. */
export function OutfitCollage({ pieces }: { pieces: ClothingItem[] }) {
  if (pieces.length === 0) return <div className={styles.collageEmpty}>No pieces</div>;
  // Top-to-bottom order (outer layer first, shoes last) reads like a person wearing it.
  const shown = groupBySlot(pieces).flatMap((g) => g.items).slice(0, 4);
  return (
    <div className={styles.collage} data-count={shown.length}>
      {shown.map((item) => (
        <div key={item.id} className={styles.collageCell}>
          <ItemThumbnail imageId={item.imageId} alt={item.name} />
        </div>
      ))}
    </div>
  );
}
