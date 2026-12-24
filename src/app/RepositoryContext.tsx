import { createContext, useContext, type ReactNode } from 'react';
import type { BackupFile, BackupSummary } from '../core/storage/backup';
import type { OutfitRepository } from '../core/storage/outfitRepository';
import type { PlanRepository } from '../core/storage/planRepository';
import type { SettingsRepository } from '../core/storage/settingsRepository';
import type { StyleProfileRepository } from '../core/storage/styleProfileRepository';
import type { StylistFeedbackRepository } from '../core/storage/stylistFeedbackRepository';
import type { WardrobeRepository } from '../core/storage/wardrobeRepository';
import type { AnalysisProviderConfig, EncodedPhoto, StyleAnalysisClient } from '../core/styleAnalysis/types';

/** The optional online album analysis, behind replaceable factories. */
export interface StyleAnalysisService {
  createClient(provider: AnalysisProviderConfig): StyleAnalysisClient;
  encodePhoto(blob: Blob): Promise<EncodedPhoto>;
}

/** Whole-database backup operations. */
export interface BackupService {
  exportBackup(): Promise<BackupFile>;
  /** Replaces all data on this device with the backup. */
  restoreBackup(backup: BackupFile): Promise<BackupSummary>;
}

export interface Repositories {
  wardrobe: WardrobeRepository;
  outfits: OutfitRepository;
  stylistFeedback: StylistFeedbackRepository;
  plans: PlanRepository;
  styleProfile: StyleProfileRepository;
  settings: SettingsRepository;
  styleAnalysis: StyleAnalysisService;
  backup: BackupService;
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

export function useBackupService(): BackupService {
  return useRepositories().backup;
}

export function useStylistFeedbackRepository(): StylistFeedbackRepository {
  return useRepositories().stylistFeedback;
}

export function usePlanRepository(): PlanRepository {
  return useRepositories().plans;
}

export function useStyleProfileRepository(): StyleProfileRepository {
  return useRepositories().styleProfile;
}

export function useSettingsRepository(): SettingsRepository {
  return useRepositories().settings;
}

export function useStyleAnalysisService(): StyleAnalysisService {
  return useRepositories().styleAnalysis;
}
