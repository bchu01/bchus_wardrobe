import { useState } from 'react';
import { useWardrobeRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { CATEGORY_LABELS, LAYER_LABELS, type ClothingItem } from '../../core/models/clothing';
import { ItemThumbnail } from './ItemThumbnail';
import styles from './Wardrobe.module.css';

interface ItemDetailSheetProps {
  item: ClothingItem;
  onEdit: () => void;
  onClose: () => void;
}

export function ItemDetailSheet({ item, onEdit, onClose }: ItemDetailSheetProps) {
  const repository = useWardrobeRepository();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    if (!window.confirm(`Delete “${item.name}”? This removes it and its photo from this device.`)) return;
    setDeleting(true);
    setError(null);
    try {
      await repository.deleteItem(item.id);
      onClose();
    } catch (cause) {
      console.error('Delete failed', cause);
      setError('The item could not be deleted. Please try again.');
      setDeleting(false);
    }
  };

  const rows: [string, string][] = [
    ['Category', CATEGORY_LABELS[item.category]],
    ['Layer', item.layer ? LAYER_LABELS[item.layer] : ''],
    ['Colors', item.colors.join(', ')],
    ['Seasons', item.seasons.join(', ')],
    ['Style', item.styles.join(', ')],
    ['Tags', item.tags.join(', ')],
    ['Notes', item.notes],
  ];

  return (
    <Sheet
      title={item.name}
      onRequestClose={onClose}
      closeLabel="Done"
      headerAction={
        <Button variant="ghost" onClick={onEdit}>
          Edit
        </Button>
      }
    >
      <div className={styles.detail}>
        <div className={styles.detailMedia}>
          <ItemThumbnail imageId={item.imageId} alt={item.name} variant="original" />
        </div>
        <dl className={styles.attributes}>
          {rows
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className={styles.attribute}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <Button variant="danger" block onClick={() => void remove()} disabled={deleting}>
          {deleting ? 'Deleting…' : 'Delete item'}
        </Button>
      </div>
    </Sheet>
  );
}
