import { useEffect, useState } from 'react';
import { useWardrobeRepository } from '../../app/RepositoryContext';
import type { ClothingItem, ImageId, StoredImage } from '../../core/models/clothing';

export type LoadState<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; error: unknown };

/** Live list of wardrobe items; re-renders whenever IndexedDB changes. */
export function useWardrobeItems(): LoadState<ClothingItem[]> {
  const repository = useWardrobeRepository();
  const [state, setState] = useState<LoadState<ClothingItem[]>>({ status: 'loading' });

  useEffect(() => {
    const subscription = repository.observeItems(
      (data) => setState({ status: 'ready', data }),
      (error) => {
        console.error('Failed to load wardrobe items', error);
        setState({ status: 'error', error });
      },
    );
    return () => subscription.unsubscribe();
  }, [repository]);

  return state;
}

/** Loads one stored image record (original + thumbnail blobs). */
export function useStoredImage(imageId: ImageId): LoadState<StoredImage | undefined> {
  const repository = useWardrobeRepository();
  const [state, setState] = useState<{ id: ImageId; value: LoadState<StoredImage | undefined> } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!imageId) return; // nothing to load
    repository.getImage(imageId).then(
      (data) => !cancelled && setState({ id: imageId, value: { status: 'ready', data } }),
      (error: unknown) => {
        console.error('Failed to load image', imageId, error);
        if (!cancelled) setState({ id: imageId, value: { status: 'error', error } });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [repository, imageId]);

  if (!imageId) return { status: 'ready', data: undefined };
  // Ignore results that belong to a previous imageId.
  return state && state.id === imageId ? state.value : { status: 'loading' };
}
