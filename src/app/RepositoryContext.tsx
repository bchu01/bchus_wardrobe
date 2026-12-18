import { createContext, useContext, type ReactNode } from 'react';
import type { WardrobeRepository } from '../core/storage/wardrobeRepository';

const RepositoryContext = createContext<WardrobeRepository | null>(null);

export function RepositoryProvider({ repository, children }: { repository: WardrobeRepository; children: ReactNode }) {
  return <RepositoryContext.Provider value={repository}>{children}</RepositoryContext.Provider>;
}

export function useWardrobeRepository(): WardrobeRepository {
  const repository = useContext(RepositoryContext);
  if (!repository) throw new Error('useWardrobeRepository must be used inside <RepositoryProvider>.');
  return repository;
}
