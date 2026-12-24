import { useEffect, useMemo, useState } from 'react';
import { useStyleProfileRepository } from '../../app/RepositoryContext';
import type { InspirationPhoto, StyleProfile } from '../../core/models/styleProfile';
import { buildStylistProfile } from '../../core/stylist/stylistProfile';
import type { StylistProfile } from '../../core/stylist/types';
import type { LoadState } from '../wardrobe/hooks';

export interface StyleProfileState {
  profile: LoadState<StyleProfile | null>;
  photos: LoadState<InspirationPhoto[]>;
  /** What the stylist uses; null while loading, on error, or when the user has no style profile. */
  stylistProfile: StylistProfile | null;
}

/** Live "My style" profile and inspiration photos. */
export function useStyleProfile(): StyleProfileState {
  const repository = useStyleProfileRepository();
  const [profile, setProfile] = useState<LoadState<StyleProfile | null>>({ status: 'loading' });
  const [photos, setPhotos] = useState<LoadState<InspirationPhoto[]>>({ status: 'loading' });

  useEffect(() => {
    const profileSub = repository.observeProfile(
      (data) => setProfile({ status: 'ready', data }),
      (error) => {
        console.error('Failed to load the style profile', error);
        setProfile({ status: 'error', error });
      },
    );
    const photoSub = repository.observeInspiration(
      (data) => setPhotos({ status: 'ready', data }),
      (error) => {
        console.error('Failed to load inspiration photos', error);
        setPhotos({ status: 'error', error });
      },
    );
    return () => {
      profileSub.unsubscribe();
      photoSub.unsubscribe();
    };
  }, [repository]);

  const stylistProfile = useMemo(
    () =>
      buildStylistProfile(
        profile.status === 'ready' ? profile.data : null,
        photos.status === 'ready' ? photos.data : [],
      ),
    [profile, photos],
  );

  return { profile, photos, stylistProfile };
}
