/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves the app from /<repo>/; local dev and preview use '/'.
// Set BASE_PATH (e.g. "/bchus_wardrobe/") for the Pages build — see .github/workflows/deploy.yml.
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      // 'prompt' lets the app ask before activating a new version, so unsaved work is never lost mid-edit.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/apple-touch-icon.png', 'icons/icon.svg'],
      manifest: {
        name: 'Wardrobe',
        short_name: 'Wardrobe',
        description: 'Your personal, offline wardrobe.',
        // Relative to the manifest URL, so they follow `base` wherever the app is hosted.
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f6f4f0',
        theme_color: '#f6f4f0',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The lazily loaded Anthropic SDK chunk (optional online album analysis) is precached with the rest so app
        // versions never mix. There is deliberately NO runtimeCaching: the only routes are precache + the navigation
        // fallback, so API requests to api.anthropic.com always go to the network and are never cached.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
      devOptions: { enabled: false },
    }),
  ],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
});
