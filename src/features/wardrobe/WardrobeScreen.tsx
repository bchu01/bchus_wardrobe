import { useState } from 'react';
import { Button } from '../../components/Button';
import { CATEGORY_LABELS, type ClothingItem, type ItemId } from '../../core/models/clothing';
import { BackupSheet } from '../backup/BackupSheet';
import { ItemFormSheet } from './ItemFormSheet';
import { ItemDetailSheet } from './ItemDetailSheet';
import { ItemThumbnail } from './ItemThumbnail';
import { WardrobeFilters } from './WardrobeFilters';
import { EMPTY_FILTER, filterItems, isFilterActive } from '../../core/services/wardrobeFilter';
import { useWardrobeItems } from './hooks';
import styles from './Wardrobe.module.css';

export function WardrobeScreen() {
  const items = useWardrobeItems();
  const [isAdding, setIsAdding] = useState(false);
  const [selectedId, setSelectedId] = useState<ItemId | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [showBackup, setShowBackup] = useState(false);
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const visible = items.status === 'ready' ? filterItems(items.data, filter) : [];

  const selectedItem =
    items.status === 'ready' && selectedId ? items.data.find((item) => item.id === selectedId) : undefined;

  return (
    <section className={styles.screen} aria-labelledby="wardrobe-title">
      <header className={styles.header}>
        <div>
          <h1 id="wardrobe-title" className={styles.title}>
            Wardrobe
          </h1>
          {items.status === 'ready' && items.data.length > 0 && (
            <p className={styles.subtitle}>
              {items.data.length} {items.data.length === 1 ? 'piece' : 'pieces'}
            </p>
          )}
        </div>
        <div className={styles.headerActions}>
          {items.status === 'ready' && (
            <Button variant="ghost" onClick={() => setShowBackup(true)}>
              Backup
            </Button>
          )}
          {items.status === 'ready' && items.data.length > 0 && <Button onClick={() => setIsAdding(true)}>Add</Button>}
        </div>
      </header>

      {items.status === 'loading' && <p className={styles.message}>Loading your wardrobe…</p>}

      {items.status === 'error' && (
        <div className={styles.message} role="alert">
          <p>Your wardrobe couldn’t be loaded from this device’s storage.</p>
          <Button variant="secondary" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </div>
      )}

      {items.status === 'ready' && items.data.length === 0 && <EmptyState onAdd={() => setIsAdding(true)} />}

      {items.status === 'ready' && items.data.length > 0 && (
        <WardrobeFilters items={items.data} filter={filter} onChange={setFilter} />
      )}

      {items.status === 'ready' && items.data.length > 0 && visible.length === 0 && (
        <div className={styles.message}>
          <p>No pieces match these filters.</p>
          <Button variant="secondary" onClick={() => setFilter(EMPTY_FILTER)}>
            Clear filters
          </Button>
        </div>
      )}

      {visible.length > 0 && (
        <ul className={styles.grid} aria-label={isFilterActive(filter) ? `${visible.length} matching pieces` : 'All pieces'}>
          {visible.map((item) => (
            <li key={item.id}>
              <ItemTile item={item} onOpen={() => setSelectedId(item.id)} />
            </li>
          ))}
        </ul>
      )}

      {showBackup && <BackupSheet onClose={() => setShowBackup(false)} />}
      {isAdding && <ItemFormSheet onClose={() => setIsAdding(false)} />}
      {selectedItem && (
        <ItemDetailSheet item={selectedItem} onEdit={() => setIsEditing(true)} onClose={() => setSelectedId(null)} />
      )}
      {selectedItem && isEditing && <ItemFormSheet item={selectedItem} onClose={() => setIsEditing(false)} />}
    </section>
  );
}

function ItemTile({ item, onOpen }: { item: ClothingItem; onOpen: () => void }) {
  return (
    <button type="button" className={styles.tile} onClick={onOpen}>
      <div className={styles.tileMedia}>
        <ItemThumbnail imageId={item.imageId} alt={item.name} />
      </div>
      <span className={styles.tileName}>{item.name}</span>
      <span className={styles.tileMeta}>{CATEGORY_LABELS[item.category]}</span>
    </button>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <div className={styles.empty}>
      <h2 className={styles.emptyTitle}>Start with one piece</h2>
      <p className={styles.emptyText}>
        Photograph a piece of clothing or pick a photo from your library. Everything stays on this device.
      </p>
      <Button onClick={onAdd}>Add clothing</Button>
    </div>
  );
}
