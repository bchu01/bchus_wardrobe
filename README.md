# Wardrobe

A personal, offline-first wardrobe PWA for iPhone (React + TypeScript + Vite, IndexedDB).
Project context for coding agents: `AGENTS.md`, `PROJECT_MEMORY.md`, `HANDOFF.md`.

## Commands

```sh
npm install
npm run dev        # dev server (no service worker)
npm run build      # typecheck + production build (with service worker)
npm run preview    # serve the production build on :4173
npm run typecheck
npm run lint
npm test
npm run icons      # regenerate PNG icons from public/icons/*.svg (macOS)
```

All data and photos stay in the browser's IndexedDB on the device.
