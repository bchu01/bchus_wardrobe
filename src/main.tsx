import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { RepositoryProvider } from './app/RepositoryContext';
import { WardrobeDatabase } from './core/storage/database';
import { DexieWardrobeRepository } from './core/storage/wardrobeRepository';
import './core/design-system/global.css';

const repository = new DexieWardrobeRepository(new WardrobeDatabase());

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <RepositoryProvider repository={repository}>
      <App />
    </RepositoryProvider>
  </StrictMode>,
);
