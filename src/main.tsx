import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { RepositoryProvider, type Repositories } from './app/RepositoryContext';
import { createBackup, restoreBackup } from './core/storage/backup';
import { WardrobeDatabase } from './core/storage/database';
import { DexieOutfitRepository } from './core/storage/outfitRepository';
import { DexiePlanRepository } from './core/storage/planRepository';
import { DexieSettingsRepository } from './core/storage/settingsRepository';
import { DexieStyleProfileRepository } from './core/storage/styleProfileRepository';
import { DexieStylistFeedbackRepository } from './core/storage/stylistFeedbackRepository';
import { DexieWardrobeRepository } from './core/storage/wardrobeRepository';
import { createAnthropicStyleAnalysisClient } from './core/styleAnalysis/anthropicClient';
import { createOllamaStyleAnalysisClient } from './core/styleAnalysis/ollamaClient';
import { encodePhotoForAnalysis } from './core/styleAnalysis/photoEncoding';
import { DEFAULT_RULES } from './core/stylist/rules';
import './core/design-system/global.css';

const db = new WardrobeDatabase();
const repositories: Repositories = {
  wardrobe: new DexieWardrobeRepository(db),
  outfits: new DexieOutfitRepository(db),
  stylistFeedback: new DexieStylistFeedbackRepository(db),
  plans: new DexiePlanRepository(db),
  styleProfile: new DexieStyleProfileRepository(db, {
    knownColors: new Set(DEFAULT_RULES.colors.map((c) => c.name)),
    knownStyleWords: new Set(DEFAULT_RULES.styleWords.map((s) => s.id)),
  }),
  settings: new DexieSettingsRepository(db),
  // Online only when the user starts an analysis: Claude with the user's own key (the SDK loads lazily inside the
  // client), or a local model on the user's own computer.
  styleAnalysis: {
    createClient: (provider) =>
      provider.kind === 'anthropic'
        ? createAnthropicStyleAnalysisClient(provider.apiKey)
        : createOllamaStyleAnalysisClient({ url: provider.url, model: provider.model }),
    encodePhoto: encodePhotoForAnalysis,
  },
  backup: {
    exportBackup: () => createBackup(db),
    restoreBackup: (backup) => restoreBackup(db, backup),
  },
};

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <RepositoryProvider repositories={repositories}>
      <App />
    </RepositoryProvider>
  </StrictMode>,
);
