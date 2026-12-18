import { useEffect, useState } from 'react';
import { useOutfitRepository } from '../../app/RepositoryContext';
import type { ClothingItem, ItemId } from '../../core/models/clothing';
import type { Outfit } from '../../core/models/outfit';
import type { LoadState } from '../wardrobe/hooks';

/** Live list of saved outfits, most recently updated first. */
export function useOutfits(): LoadState<Outfit[]> {
  const repository = useOutfitRepository();
  const [state, setState] = useState<LoadState<Outfit[]>>({ status: 'loading' });

  useEffect(() => {
    const subscription = repository.observeOutfits(
      (data) => setState({ status: 'ready', data }),
      (error) => {
        console.error('Failed to load outfits', error);
        setState({ status: 'error', error });
      },
    );
    return () => subscription.unsubscribe();
  }, [repository]);

  return state;
}

/** Resolves an outfit's item ids to items, preserving order and skipping any that no longer exist. */
export function resolvePieces(itemIds: readonly ItemId[], itemsById: ReadonlyMap<ItemId, ClothingItem>): ClothingItem[] {
  return itemIds.flatMap((id) => {
    const item = itemsById.get(id);
    return item ? [item] : [];
  });
}
