import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { RepositoryProvider, type Repositories } from './app/RepositoryContext';
import { createBackup, restoreBackup } from './core/storage/backup';
import { WardrobeDatabase } from './core/storage/database';
import { DexieOutfitRepository } from './core/storage/outfitRepository';
import { DexiePlanRepository } from './core/storage/planRepository';
import { DexieStylistFeedbackRepository } from './core/storage/stylistFeedbackRepository';
import { DexieWardrobeRepository } from './core/storage/wardrobeRepository';
import './core/design-system/global.css';

const db = new WardrobeDatabase();
const repositories: Repositories = {
  wardrobe: new DexieWardrobeRepository(db),
  outfits: new DexieOutfitRepository(db),
  stylistFeedback: new DexieStylistFeedbackRepository(db),
  plans: new DexiePlanRepository(db),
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
