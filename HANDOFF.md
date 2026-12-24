# HANDOFF.md — Current Development State

Last updated: 2026-12-24
Current agent: Claude Code (Opus 5.5), desktop app
Project status: Phase 1 complete (user did the iPhone test). Phase 2 done: generator, insights, pieces to buy next, week planner (packing lists dropped by the user). Phase 3 step 1 done: offline rules-based smart stylist with research-based updatable rules, photo color detection, and learning from 👍/👎 on suggestions and tried outfits. Optional AI providers not started (`docs/ai-styling-research.md`). Tabs: Wardrobe, Outfits, Plan, Insights.

## Current phase and objective
Phase 1 — Essential MVP. Objective: a working wardrobe inventory, then outfits. See `PROJECT_MEMORY.md` §4 and `AGENTS.md` for the full roadmap.

## What changed this session
- Renamed `AGENTS (2).md` → `AGENTS.md` (CLAUDE.md imports `@AGENTS.md`). `Master_Prompt_PWA.md` is **not in the repo**; `AGENTS.md` + `PROJECT_MEMORY.md` are the active brief.
- Scaffolded React 19 + TypeScript 6 (strict) + Vite 8 app by hand (no template):
  - `package.json`, `tsconfig*.json`, `eslint.config.js`, `vite.config.ts`, `index.html`, `.gitignore`, `.claude/launch.json` (dev :5173, preview :4173).
  - TypeScript is pinned to `~6.0.3` because `typescript-eslint` 8 does not support TS 7 yet.
- PWA basics: `vite-plugin-pwa` (generateSW, `registerType: 'prompt'`), manifest (standalone, portrait, icons), iOS meta tags, safe-area CSS. Icons in `public/icons/` generated from SVG with `npm run icons` (macOS `sips`).
- Code layout:
  - `src/core/models/clothing.ts` — types; categories in display order **hats, tops, belts, bottoms, outerwear, shoes, accessories, other**; layers only kept for `LAYERED_CATEGORIES` (tops/outerwear/other); `COLOR_SWATCHES` + `swatchFor` (known swatch → valid CSS color name → null); `parseTags`, `normalizeDraft`. `StoredImage.cutout?` = transparent PNG (optional; older records lack it).
  - `src/core/storage/database.ts` — Dexie schema **v2**: v1 `items`, `images` (metadata separate from blobs); v2 adds `outfits` (`*itemIds` multi-entry index).
  - `src/core/models/outfit.ts` — `Outfit` (ordered `itemIds`, tags, notes), slots (hat/outer/mid/base/belt/bottoms/shoes/accessories/other) via `slotForItem`/`groupBySlot`, `normalizeOutfitDraft`, `copyName`.
  - `src/core/storage/outfitRepository.ts` — `OutfitRepository` + Dexie impl: create/update (reject unknown item ids), duplicate (unique "(copy n)" names), delete, observe.
  - `src/core/storage/wardrobeRepository.ts` — `WardrobeRepository` interface + `DexieWardrobeRepository` (atomic add/update/delete; `updateItem` can replace the photo and deletes the old image; live `observeItems`). Deleting an item also removes it from every outfit in the same transaction.
  - `src/core/services/imageProcessing.ts` — keeps the original blob; optional background removal at ≤1600px → PNG `cutout`; 480px thumbnail (PNG from the cutout, else JPEG).
  - `src/core/services/autoCrop.ts` — pure, tested background removal: median border color, flood fill from the border within tolerance, crop + padding, soft edge; refuses busy backgrounds (`busy-background`/`no-subject`/`subject-fills-photo`) instead of guessing.
  - Manual crop: `CropRect` (fractions of the EXIF-rotated original), `normalizeCrop`, `cropToPixels`, `displayBlob` in `clothing.ts`; `StoredImage.crop?` + `cropped?` (JPEG ≤2048px, only when cropped without a cutout). `processImportedImage(..., {crop})` crops first, then optional background removal and thumbnail. `src/core/services/cropGeometry.ts` (`moveCrop`/`resizeCrop`). `src/features/wardrobe/CropPhotoSheet.tsx` (drag box, 8 handles with 44px targets, arrow keys / Alt+arrows, Reset to whole photo); "Crop photo"/"Adjust crop" button in `ItemFormSheet`. Original always kept; Save photo also shares the cropped JPEG; backups carry crop + cropped (optional fields).
  - Freehand trace crop: `OutlinePoint`, `PhotoEdit`, `normalizeOutline` (≥3 pts, min area, ≤600 pts), `outlineBounds`, `polygonArea`, `hasTransparentDisplay` in `clothing.ts`; `StoredImage.outline?`. `processImportedImage(..., {outline})`: outline wins over box crop, skips background removal, clips to the polygon → transparent PNG in `cropped` + PNG thumbnail (`outlineToCanvasPoints` is the tested mapping). `CropPhotoSheet` has a Box | Trace switch (SVG overlay, `thinPath`, Clear). Form disables Remove background while an outline exists. Backups validate/restore `outline` (optional).
  - Insights: `src/core/services/wardrobeInsights.ts` (pure `computeInsights(items, outfits)`: totals, category breakdown (single-valued), color/season/style breakdowns (multi-valued, with a "No … set" row), most-used items, unused items, average pieces per outfit; whole-number percents of all items). `src/features/insights/InsightsScreen.tsx` + `Insights.module.css` (stat tiles, CSS bar charts, thumbnail strips; empty state → wardrobe). Third tab "Insights" in `src/app/destinations.ts`/`App.tsx`.
  - Smart stylist (`src/core/stylist/`): `types.ts` (contracts: StyleRules schema, StyleConstraints, StylistProvider, Suggestion, StylistFeedback); `rules/style-rules.json` (v2: 35 colors, 19 occasions, 15 style words, 18 sources) + `rules/index.ts` (`DEFAULT_RULES`, strict `parseStyleRules`, `findColor`); `parsePrompt.ts` (longest-phrase matching, negation, anchor categories, formality narrowing); `scoring.ts` (item formality, color harmony, leather match, weighted `scoreOutfit` with ≤3 reasons); `rulesStylist.ts` (`createRulesStylist(rules)` → provider; samples 60–150 candidates, returns distinct best looks; ids validated against wardrobe; replace-a-piece via locked/exclude). How to update rules: `docs/styling-rules.md`.
  - Stylist feedback: Dexie **v3** `stylistFeedback` table (`id, createdAt, *itemIds`), `src/core/storage/stylistFeedbackRepository.ts` (cap 500, rejects unknown items), cleaned up on item delete, optional `stylistFeedback` in backups (format version still 1). `useStylistFeedbackRepository()` in RepositoryContext.
  - `src/features/outfits/StyleMeSheet.tsx`: prompt + example chips, "Build around…" anchor picker, 3 suggestion cards (collage, reasons, per-piece Replace, 👍/👎 saved as feedback, Save → outfit tagged `styled` + occasion), Regenerate. Entry: "Style me" in the Outfits header (actions wrap under the title at 375px) and empty state.
  - Item form: "Revert to original" undoes crop/trace/background removal.
  - Color detection: `src/core/services/colorDetection.ts` (pure CIELAB classification to the 18 swatch names; ignores transparent pixels / border background; ≥12% share, max 3). `processImportedImage` returns `detectedColors` (not stored); `detectColorsFromBlob` for saved items. Item form auto-fills colors when untouched, otherwise offers "Use these"; "Detect from photo" when editing.
  - Pieces to buy next: `src/core/stylist/rules/staples.json` (34 staples, versioned, validated by `staples.ts`) + `src/core/services/wardrobeGaps.ts` (`findWardrobeGaps`: skips owned staples, counts new valid core outfits (top+bottoms(+shoes)) per staple, add-ons weighted 0.3; samples ≤40 per category on big wardrobes). Card in Insights after Categories.
  - Week planner: `src/core/models/plan.ts` (local date keys, week helpers), Dexie **v4** `plans: 'date, outfitId, updatedAt'`, `src/core/storage/planRepository.ts` (`setPlan` returns null when the plan is emptied; unknown outfits rejected; deleted outfits shown as "Outfit was deleted"), optional `plans` in backups (export nulls plans pointing at deleted outfits). `src/features/plan/` Plan tab (week nav, 7 day cards, picker sheet with note).
  - Plan my week (2026-12-24): `src/core/stylist/weekPlanner.ts` (`planWeek`/`restyleDay` over `suggestOutfits` with week variety levels: tops/bottoms ≤2 uses, others ≤4, no same top/bottoms on adjacent days, no repeats; relaxes step by step for small wardrobes with one note). `DayPlan.itemIds` (styled look, non-indexed, no Dexie bump; old records read as null; outfit and look are mutually exclusive), `setPlans` (atomic multi-day write), backup validates `itemIds` and drops deleted items on export. `src/features/plan/PlanWeekSheet.tsx` (pick days + per-day occasion chips, keep/replace planned days, preview with Restyle/Remove, Save). Day cards show styled looks with "Save as outfit" (creates "<Weekday> look", tag `planned`).
  - Tried-outfit ratings: stored in `stylistFeedback` with prompt `outfit:<id>` (`src/core/stylist/feedbackSignals.ts`); `rateOutfit` / `listOutfitRatings` on the feedback repository. Scoring learns items, pairs, colors, styles and formality from ratings; tried ratings ×2; 90-day half-life; looks ≥75% like a 👎 look are penalised. UI: "Tried it?" 👍/👎 in outfit detail, badges on cards, "Using your N outfit ratings" in Style me.
  - `src/core/services/shareFiles.ts` — `deliverFiles` (share sheet → Photos/Files, else single-file download), `photoFileName`.
  - `src/core/services/persistentStorage.ts` — best-effort `navigator.storage.persist()` after first save.
  - `src/app/` — `App`, `AppShell` (bottom tab bar: Wardrobe, Outfits), `destinations.ts`, `RepositoryContext` (provides `wardrobe`, `outfits` repositories and `backup` service), `UpdatePrompt` (asks before activating new SW).
  - `src/components/` — `Button`, `Sheet` (native `<dialog>`), `SingleChoiceChips`/`MultiChoiceChips` (optional color swatch dots), `colorOptions`, `BlobImage` (creates + revokes object URLs).
  - `src/features/wardrobe/` — `WardrobeScreen` (grid, empty/error states), `ItemFormSheet` (add **and** edit: Take photo / Choose from library, **Remove background** switch (default on, remembered per device in localStorage; re-runs on the original so it can be undone; works for existing items), category required, layer only for layered categories, colors with swatches + "Add a color" custom field, seasons, style, tags, notes), `ItemDetailSheet` (full photo/cutout, attributes, Edit, **Save photo** (original + cutout via share sheet), delete with confirm), `hooks.ts`.
  - `src/core/services/outfitGenerator.ts` — pure `generateOutfit(wardrobe, options, random)`: tops+bottoms core, optional mid/outer (season-weighted), shoes, hat/belt/accessory by chance; season/style filters, `excludeIds`, `lockedIds` (override filters), avoids `recent` repeats, limits clashing colors; injected RNG; typed failures.
  - Outfit `layout?` (`{pieces:[{itemId,x,y,w,z}]}`, board fractions) — no schema bump; missing → `autoLayout` (head-to-toe flat-lay). `resolveLayout` keeps saved positions and auto-places new pieces; deleting an item removes it from layouts; backups validate/restore layouts.
  - `src/features/outfits/` — `OutfitCollage` (3:4 flat-lay board on cards and detail), `ArrangeOutfitSheet` (drag, Smaller/Larger, Bring to front, arrow-key nudge, Reset layout, Save), `GenerateOutfitSheet` (filters, Lock, ×, Shuffle, Save → tagged `generated`), `OutfitsScreen` (cards with collage, Generate + Create header buttons, empty states incl. "Add clothing first"), `OutfitEditorSheet` (tap wardrobe tiles to add/remove, category filter, pieces grouped by slot with remove buttons, name/tags/notes), `OutfitDetailSheet` (Edit, Duplicate, Delete), `PiecesBySlot`, `hooks.ts`.
  - `src/core/storage/backup.ts` — versioned JSON backup (`format: 'wardrobe-backup', version: 1`; photos base64-embedded), strict `parseBackup` validation (types, enums, duplicate ids, item→photo and outfit→item references, newer-version message), `restoreBackup` replaces all data in one transaction (photos decoded first, so a damaged file changes nothing).
  - `src/features/backup/BackupSheet.tsx` — opened from the Wardrobe header "Backup" button (also shown on the empty state, for restoring onto a new device). Honest storage explanation, usage estimate, last-backup date (localStorage convenience only), Export (share sheet on iPhone → Save to Files; download elsewhere), **Save all photos** (shares every original → "Save Images" to Photos; disabled where multi-file share is unsupported), Restore (confirm dialog). Backups include cutouts (optional field; older backups still load).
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
- 2026-12-24: Category chips show Hats, Tops, Belts, Bottoms, Outerwear, Shoes, Accessories, Other; Layer hidden for Hats, shown for Tops. Custom colors "Teal" (CSS swatch) and "Heather" (neutral dot) added via the Add a color field.
- 2026-12-24: Background removal on a synthetic 3000×4000 shirt-on-beige JPEG (gradient + noise + shadow): cutout preview in ~0.8 s (desktop); switch off restores the full photo, on re-cuts; saved item has original JPEG + 70 KB PNG cutout + PNG thumbnail; grid tile shows the cutout.
- 2026-12-24: Save photo (share stubbed in-page) shared `top.jpg` + `top-cutout.png`; Save all photos shared 6 originals.
- 2026-12-24: Generator: Generate → 2-piece look; Lock a piece + Shuffle + Save → detail opens with `generated` tag.
- 2026-12-24: Collage: cards show the flat-lay board; Arrange collage → drag jeans + Smaller → Save → card updated and layout persisted after reload. (Synthetic non-cutout test images only.)
- 2026-12-24: Manual crop on a synthetic 1200×1600 JPEG: corner drags → Done → preview shows the crop → saved item keeps the 1200×1600 original plus a 598×801 cropped JPEG and the crop rect; Edit shows "Adjust crop"; toggling Remove background keeps the crop.
- 2026-12-24: Trace crop on a synthetic busy-background 1200×1600 JPEG: traced around the ellipse (synthetic pointer events; `setPointerCapture` stubbed in-page because synthetic pointers can't be captured) → dimmed outside → Done → Remove background switch off+disabled → saved: 648×960 PNG `cropped` with transparent corners, 121-point outline, original kept; grid tile shows the cut-out.
- 2026-12-24: Insights tab at 375px with 8 synthetic items / 2 outfits: tiles, category/color/season/style bars with percents and swatches, most-used and unused strips render correctly.
- 2026-12-24: "Revert to original" (shown in the item form when a crop, trace or background removal is applied) reprocessed the traced item back to the untouched photo with background removal off.
- 2026-12-24: Style me (synthetic test wardrobe, 375px): "Dinner" → 3 looks with reasons and notes; "office look no red" excluded the red top; 👍 stored in `stylistFeedback`; Replace on the only coat reported nothing else fits; Build around a top → every look included it; Save opened the new outfit (tag `styled`, note with the prompt).
- 2026-12-24 (fresh browser profile, synthetic items, 375px): color detection filled "Navy" for a navy shirt on beige (background ignored); Insights "Pieces to buy next" with 6 items and no shoes → white sneakers / brown leather shoes (+6 outfits) first, with pairing thumbnails; Plan tab → planned today with a note, Change/Clear shown; 👍 on an outfit → badge on card and "Using your 1 outfit rating." in Style me.
- 2026-12-24: Plan my week (375px, synthetic items): sheet kept today's planned outfit, styled 3 days with reasons, Restyle changed Sunday, Save filled the day cards as styled looks, Save as outfit created "Friday look" and linked the day.
- Service worker activated and controlling the page; Workbox precache holds app shell. No console errors.

## Verification (commands and results, latest 2026-12-24)
- `npm run typecheck` → pass, no errors.
- `npm run lint` → pass, no warnings.
- `npm test` → 23 test files, 292 tests passed (incl. migration, backup with cutouts/layouts/crops, auto-crop, crop geometry, generator, layout).
- `npm run build` → success.
- Offline launch: **verified in desktop browser** (server stopped). Airplane mode on iPhone: not tested.
- Real iPhone Safari / Home Screen: **not tested** (camera capture, HEIC import, safe areas unverified on device).

## Known issues / unverified assumptions
- Camera (`capture="environment"`) and real photo import not tested on an iPhone; only a synthetic JPEG was used.
- Original photos are stored as-is (may be large, several MB each). Consider a capped "display" size later if storage becomes a concern.
- Thumbnail generation runs on the main thread (decode is async via `createImageBitmap`). Move to a Worker/OffscreenCanvas if imports feel slow.
- Background removal is heuristic (plain backgrounds only); garments the same color as the surface (white shirt on white sheet) can be partly removed — the user sees a preview and can turn it off. A ML model (e.g. on-device segmentation) would be more robust but is a large dependency; not added. Processing runs on the main thread (~0.8 s desktop for 12 MP; iPhone untested).
- Tag-only filter chips not added (tags are covered by text search).
- Backup embeds full-size originals as base64 in memory; very large wardrobes (hundreds of multi-MB photos) may strain iPhone memory during export. Consider a zip/streamed format later if needed.
- Export via `navigator.share` on iPhone not yet tested on a device.
- Hosting: GitHub Actions workflow `.github/workflows/deploy.yml` builds with `BASE_PATH=/bchus_wardrobe/` and deploys to GitHub Pages → https://bchu01.github.io/bchus_wardrobe/ . Pages is enabled (Settings → Pages → Source = "GitHub Actions", set by the user on 2026-12-18). `gh` CLI is not installed here; redeploy by pushing to `main`.
- Live deploy verified 2026-12-18: workflow run succeeded; site, manifest and `sw.js` return 200 (`sw.js` served as `application/javascript`). The app renders at the live URL in the Claude desktop in-app browser, but **service-worker registration failed there** ("unknown error occurred when fetching the script") although a normal fetch of the same file succeeds. The identical build registers fine on localhost, so this is most likely a limitation of that embedded browser with remote origins — **unverified**: confirm on iPhone Safari (open once online, wait, then airplane mode + relaunch from Home Screen).
- `vite.config.ts` reads `BASE_PATH` (default `/`); manifest `start_url`/`scope` are relative (`.`). Local subpath check: `preview-pages` launch config (port 4174) — verified SW scope `/bchus_wardrobe/`, start URL and icons resolve.
- Each sprint is committed on `main` and pushed to `origin`. `.DS_Store` is gitignored.

- Trace and crop handles not tested with a real finger on iPhone (trace tested with synthetic pointer events only); crop is free-form (no aspect presets or rotation).
- Collage dragging not tested with real touch on iPhone; pieces without cutouts render as rectangles that overlap.
- Color detection, gaps counting and rating weights are tuned only on synthetic data; real-photo accuracy (warm whites vs cream, dark navy vs black) unverified. Plans referencing a deleted outfit stay until cleared. Week planner variety tuned only on synthetic wardrobes; "Save as outfit" is two writes (if the second fails, a retry makes a duplicate outfit). Colors like denim/camel/charcoal show the neutral "unknown" swatch dot.
- Stylist quality depends on item metadata (colors/styles/names); items without colors are ignored for harmony. Not tested on iPhone or with real photos/wardrobes. Rules are not yet user-importable in-app (edit the JSON + rebuild).
- Generator is random rules only (no learning from feedback); color scoring is a simple neutral/non-neutral heuristic.

## Single best next task
User to try the new features (incl. Plan my week) on the iPhone with real clothes. Then candidates from the idea list: wear tracking ("Wore it today", last worn, cost per wear), laundry mode (exclude items from stylist/generator), "Style this piece" shortcut from item detail, personal style preferences (favourite / never colours and items) feeding the stylist, backup reminders. Phase 3 step 2 (optional local-model provider) per `docs/ai-styling-research.md`.

## Decisions to keep in PROJECT_MEMORY.md
Recorded in the Decision Log this session (Dexie, vite-plugin-pwa prompt-mode, TS 6 pin, no placeholder tabs, roadmap ordering note).

## Handoff checklist for every agent
- Update this file with actual code changes and verification results.
- Record meaningful decisions in `PROJECT_MEMORY.md`.
- Never claim tests/builds pass unless run.
- State the single best next task.
