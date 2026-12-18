# HANDOFF.md — Current Development State

Last updated: 2026-12-18
Current agent: Claude Code (Opus 5.5), desktop app
Project status: Phase 1 core flows built — wardrobe (add/view/edit/replace photo/delete, search/filter) and outfits (create/view/edit/duplicate/delete). Backup export/restore done. Offline launch verified in a desktop browser. Not yet: hosting, iPhone test, crop. Working in small sprints, each pushed to `origin/main`.

## Current phase and objective
Phase 1 — Essential MVP. Objective: a working wardrobe inventory, then outfits. See `PROJECT_MEMORY.md` §4 and `AGENTS.md` for the full roadmap.

## What changed this session
- Renamed `AGENTS (2).md` → `AGENTS.md` (CLAUDE.md imports `@AGENTS.md`). `Master_Prompt_PWA.md` is **not in the repo**; `AGENTS.md` + `PROJECT_MEMORY.md` are the active brief.
- Scaffolded React 19 + TypeScript 6 (strict) + Vite 8 app by hand (no template):
  - `package.json`, `tsconfig*.json`, `eslint.config.js`, `vite.config.ts`, `index.html`, `.gitignore`, `.claude/launch.json` (dev :5173, preview :4173).
  - TypeScript is pinned to `~6.0.3` because `typescript-eslint` 8 does not support TS 7 yet.
- PWA basics: `vite-plugin-pwa` (generateSW, `registerType: 'prompt'`), manifest (standalone, portrait, icons), iOS meta tags, safe-area CSS. Icons in `public/icons/` generated from SVG with `npm run icons` (macOS `sips`).
- Code layout:
  - `src/core/models/clothing.ts` — types, categories/layers/seasons, `parseTags`, `normalizeDraft`.
  - `src/core/storage/database.ts` — Dexie schema **v2**: v1 `items`, `images` (metadata separate from blobs); v2 adds `outfits` (`*itemIds` multi-entry index).
  - `src/core/models/outfit.ts` — `Outfit` (ordered `itemIds`, tags, notes), slots (outer/mid/base/bottoms/shoes/accessories/other) via `slotForItem`/`groupBySlot`, `normalizeOutfitDraft`, `copyName`.
  - `src/core/storage/outfitRepository.ts` — `OutfitRepository` + Dexie impl: create/update (reject unknown item ids), duplicate (unique "(copy n)" names), delete, observe.
  - `src/core/storage/wardrobeRepository.ts` — `WardrobeRepository` interface + `DexieWardrobeRepository` (atomic add/update/delete; `updateItem` can replace the photo and deletes the old image; live `observeItems`). Deleting an item also removes it from every outfit in the same transaction.
  - `src/core/services/imageProcessing.ts` — keeps original blob, makes 480px JPEG thumbnail via `createImageBitmap` + canvas.
  - `src/core/services/persistentStorage.ts` — best-effort `navigator.storage.persist()` after first save.
  - `src/app/` — `App`, `AppShell` (bottom tab bar: Wardrobe, Outfits), `destinations.ts`, `RepositoryContext` (provides `wardrobe`, `outfits` repositories and `backup` service), `UpdatePrompt` (asks before activating new SW).
  - `src/components/` — `Button`, `Sheet` (native `<dialog>`), `SingleChoiceChips`/`MultiChoiceChips`, `BlobImage` (creates + revokes object URLs).
  - `src/features/wardrobe/` — `WardrobeScreen` (grid, empty/error states), `ItemFormSheet` (add **and** edit: Take photo / Choose from library, category required, layer, colors, seasons, style, tags, notes; Save disabled until changed in edit mode), `ItemDetailSheet` (full photo, attributes, Edit, delete with confirm), `hooks.ts`.
  - `src/features/outfits/` — `OutfitsScreen` (cards with 2×2 collage, empty states incl. "Add clothing first"), `OutfitEditorSheet` (tap wardrobe tiles to add/remove, category filter, pieces grouped by slot with remove buttons, name/tags/notes), `OutfitDetailSheet` (Edit, Duplicate, Delete), `PiecesBySlot`, `hooks.ts`.
  - `src/core/storage/backup.ts` — versioned JSON backup (`format: 'wardrobe-backup', version: 1`; photos base64-embedded), strict `parseBackup` validation (types, enums, duplicate ids, item→photo and outfit→item references, newer-version message), `restoreBackup` replaces all data in one transaction (photos decoded first, so a damaged file changes nothing).
  - `src/features/backup/BackupSheet.tsx` — opened from the Wardrobe header "Backup" button (also shown on the empty state, for restoring onto a new device). Honest storage explanation, usage estimate, last-backup date (localStorage convenience only), Export (share sheet on iPhone → Save to Files; download elsewhere), Restore (confirm dialog).
  - `src/core/services/wardrobeFilter.ts` — pure `filterItems` (OR within a facet, AND across facets; multi-word text search), `collectFacets`, `countByCategory`.
  - `src/features/wardrobe/WardrobeFilters.tsx` — search field, scrollable category row with counts, Filters sheet (colors/seasons/styles actually used).
  - `tests/` — `clothing.test.ts`, `wardrobeRepository.test.ts` (fake-indexeddb), `wardrobeFilter.test.ts`, shared `fixtures.ts`.

## What is actually working (verified)
In the in-app browser against the production build (`npm run preview`, 375×812 mobile viewport):
- Empty state → Add clothing → synthetic test image injected into the library input → preview → category/name/color → Save → item appears in grid.
- Reload → item still present (IndexedDB persistence).
- Tap item → detail sheet with full image and attributes → Delete → item **and** image removed from IndexedDB, empty state returns.
- Search "blue" + Tops → only the matching shirt; adding a Winter refinement with no matches → "No pieces match" + Clear filters works.
- Edit: Detail → Edit → rename + replace photo → Save → detail updates, old image deleted (4 items / 4 images, 0 orphans).
- After a new build, the "A new version is ready" prompt appeared; Update reloaded into the new version.
- Real browser DB upgraded v1 → v2 on reload: 4 items intact, empty `outfits` store.
- Outfits: empty state → Create → picked coat/jeans/tee → grouped Outer/Base/Bottoms → named → Save → detail → Duplicate ("(copy)" name) → Delete → list shows 1 look with collage. No console errors.
- Backup: Export produced a 26 KB file (4 items, 4 photos, 1 outfit) — captured in-page, not downloaded. Corrupt file → "damaged (item 1 is not valid). Nothing was changed." and counts unchanged. Restoring the export after deleting an item brought back all 4 items.
- Offline: with the preview server stopped (curl → unreachable), reloading served the app from the service worker; wardrobe and outfits displayed and a new item was added and saved.
- Service worker activated and controlling the page; Workbox precache holds app shell. No console errors.

## Verification (commands and results, 2026-12-18)
- `npm run typecheck` → pass, no errors.
- `npm run lint` → pass, no warnings.
- `npm test` → 6 files, 46 tests passed (incl. v1→v2 migration and backup round-trip/validation).
- `npm run build` → success; PWA precache 17 entries (~384 KiB).
- Offline launch: **verified in desktop browser** (server stopped). Airplane mode on iPhone: not tested.
- Real iPhone Safari / Home Screen: **not tested** (camera capture, HEIC import, safe areas unverified on device).

## Known issues / unverified assumptions
- Camera (`capture="environment"`) and real photo import not tested on an iPhone; only a synthetic JPEG was used.
- Original photos are stored as-is (may be large, several MB each). Consider a capped "display" size later if storage becomes a concern.
- Thumbnail generation runs on the main thread (decode is async via `createImageBitmap`). Move to a Worker/OffscreenCanvas if imports feel slow.
- No crop/adjust yet. Tag-only filter chips not added (tags are covered by text search).
- Backup embeds full-size originals as base64 in memory; very large wardrobes (hundreds of multi-MB photos) may strain iPhone memory during export. Consider a zip/streamed format later if needed.
- Export via `navigator.share` on iPhone not yet tested on a device.
- Hosting: GitHub Actions workflow `.github/workflows/deploy.yml` builds with `BASE_PATH=/bchus_wardrobe/` and deploys to GitHub Pages → https://bchu01.github.io/bchus_wardrobe/ . Pages is enabled (Settings → Pages → Source = "GitHub Actions", set by the user on 2026-12-18). `gh` CLI is not installed here; redeploy by pushing to `main`.
- Live deploy verified 2026-12-18: workflow run succeeded; site, manifest and `sw.js` return 200 (`sw.js` served as `application/javascript`). The app renders at the live URL in the Claude desktop in-app browser, but **service-worker registration failed there** ("unknown error occurred when fetching the script") although a normal fetch of the same file succeeds. The identical build registers fine on localhost, so this is most likely a limitation of that embedded browser with remote origins — **unverified**: confirm on iPhone Safari (open once online, wait, then airplane mode + relaunch from Home Screen).
- `vite.config.ts` reads `BASE_PATH` (default `/`); manifest `start_url`/`scope` are relative (`.`). Local subpath check: `preview-pages` launch config (port 4174) — verified SW scope `/bchus_wardrobe/`, start URL and icons resolve.
- Each sprint is committed on `main` and pushed to `origin`. `.DS_Store` is gitignored.

## Single best next task
**iPhone device checklist** at https://bchu01.github.io/bchus_wardrobe/ (Safari → Share → Add to Home Screen), first confirming the service worker registers (offline relaunch works). Then: camera + library import (HEIC), safe areas, standalone navigation, share-sheet export, airplane-mode launch, data after close/reopen. Remaining Phase 1 polish: optional crop/adjust.

## Decisions to keep in PROJECT_MEMORY.md
Recorded in the Decision Log this session (Dexie, vite-plugin-pwa prompt-mode, TS 6 pin, no placeholder tabs, roadmap ordering note).

## Handoff checklist for every agent
- Update this file with actual code changes and verification results.
- Record meaningful decisions in `PROJECT_MEMORY.md`.
- Never claim tests/builds pass unless run.
- State the single best next task.
