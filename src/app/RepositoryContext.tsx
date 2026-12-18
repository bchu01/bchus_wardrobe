import { createContext, useContext, type ReactNode } from 'react';
import type { OutfitRepository } from '../core/storage/outfitRepository';
import type { WardrobeRepository } from '../core/storage/wardrobeRepository';

export interface Repositories {
  wardrobe: WardrobeRepository;
  outfits: OutfitRepository;
}

const RepositoryContext = createContext<Repositories | null>(null);

export function RepositoryProvider({ repositories, children }: { repositories: Repositories; children: ReactNode }) {
  return <RepositoryContext.Provider value={repositories}>{children}</RepositoryContext.Provider>;
}

function useRepositories(): Repositories {
  const repositories = useContext(RepositoryContext);
  if (!repositories) throw new Error('Repository hooks must be used inside <RepositoryProvider>.');
  return repositories;
}

export function useWardrobeRepository(): WardrobeRepository {
  return useRepositories().wardrobe;
}

export function useOutfitRepository(): OutfitRepository {
  return useRepositories().outfits;
}
