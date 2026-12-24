# PROJECT_MEMORY.md — Wardrobe PWA

Last reviewed: 2026-12-18

## 1. Product vision

Build a personal digital wardrobe that solves the user's problem of not having a clear overview of everything they own. Today, choosing clothes requires searching the physical wardrobe and mentally assembling outfits. The app should put the user's clothing collection in one visual place and make it easy to discover, combine, save, and pack clothes.

This is a personal-use app, initially for the user's own iPhone. It should feel like a clear, minimal, polished mobile app.

## 2. Non-negotiable constraints

- Must be installable on iPhone without paying for Apple Developer membership.
- Must not require annual renewals or seven-day iOS signing refreshes.
- Chosen approach: an offline-first Progressive Web App (PWA), installed from Safari using Share → Add to Home Screen.
- Initial installation and service-worker registration require an HTTPS website.
- After initial loading and caching, core features should work offline.
- Wardrobe data and images should be stored locally by default.
- No mandatory account, backend, subscription, cloud database, paid API, or remote image processing.
- Browser storage is not an absolute guarantee: the user can clear site data and OS storage reclamation is possible. Provide export/backup and restore; do not promise permanent, loss-proof storage.
- Preserve privacy. Do not send wardrobe photos or data to remote services without explicit consent.

## 3. Technology direction

Chosen baseline:
- React + TypeScript + Vite.
- IndexedDB for clothing records, outfits, packing lists, preferences, and image blobs.
- Service worker + Cache Storage for static app-shell/offline assets.
- Web App Manifest with standalone display mode and installable icons.
- Mobile-first responsive UI designed for iPhone Safari and Home Screen standalone mode.
- Free static HTTPS hosting for the initial visit/install, where practical.

Do not switch to native SwiftUI or a native wrapper unless the user explicitly changes this decision.

## 4. Feature roadmap and priority

### Phase 1 — Core MVP (highest priority)
1. Digital wardrobe:
   - Add clothing by taking a photo or importing from photo library.
   - Edit, crop/adjust where practical, view, update, and delete items.
   - Categorize: tops, bottoms, outerwear, shoes, accessories, other.
   - Tag layers: base, mid, outer.
   - Store attributes such as color, season, style, and custom tags.
   - Visual grid, item details, search, and filters.
2. Outfit creation:
   - Select existing wardrobe items and compose a visual outfit.
   - Add/remove/replace pieces and preview the combination.
   - Save, name, edit, duplicate, reopen, and delete curated outfits.

Phase 1 acceptance: the user can add real clothing photos, browse/manage their wardrobe, create/save outfits, close/reopen the app without losing data, and use core flows offline after caching.

### Phase 2 — Practical everyday features
3. Random outfit generator:
   - Rules-based and offline.
   - Use only items actually owned.
   - Respect category/layer compatibility.
   - Shuffle/regenerate, exclude items, optional occasion/style/season filters.
   - Avoid recent repeats when practical; allow saving results.
4. Packing lists:
   - Build lists from individual clothing items and saved outfits.
   - Organize by trip/day/category, check items off, show progress, edit/reuse lists.
5. Wardrobe statistics:
   - Total item count.
   - Breakdowns by category, color, season, and style.
   - Useful charts/percentages derived from real data and updated as the wardrobe changes.

### Phase 3 — AI styling
6. AI outfit suggestions based on the user's actual wardrobe:
   - Natural-language requests (e.g. casual, minimalist, style these pants, outfit around this jacket, dinner).
   - Consider color coordination, style, layering, season, occasion, saved looks, and preferences.
   - Recommendations must reference real wardrobe item IDs and images; never invent owned items.
   - Allow regeneration, item replacement, saving, and feedback.
   - Prefer on-device or user-controlled local inference. Keep optional; no hidden paid/remote dependency.

### Phase 4 — Virtual try-on
7. Optional AI try-on using a user-provided full-body photo and selected wardrobe garments.
   - Preserve garment details as much as possible.
   - Treat results as visual approximations, not fit guarantees.
   - Investigate iPhone browser/on-device feasibility first; this may exceed device memory/compute limits.
   - Never upload images without explicit consent. If high-quality offline try-on is impractical, document the limitation and keep it optional.

## 5. UX direction

- Minimal, clear, premium fashion/lifestyle look.
- Neutral restrained palette, clear typography, generous whitespace.
- Clothing images are the visual focus.
- Obvious navigation and primary actions; no hidden essential features.
- Four primary destinations: Wardrobe, Outfits, Packing, Insights.
- Make Add Clothing, Create Outfit, Generate Outfit, and Create Packing List easy to discover.
- AI styling belongs under Outfits where practical.
- No fake sample clothing in the real wardrobe.

## 6. Development rules

- Build in phases. Complete and test Phase 1 before moving on.
- Keep architecture modular and scalable; separate UI, domain logic, persistence, image processing, PWA concerns, and replaceable AI services.
- TypeScript strict mode; avoid `any`, giant components, duplicated logic, swallowed errors, and unnecessary dependencies.
- IndexedDB persistence must be versioned and migrated safely.
- Provide complete backup/restore including photos and relationships.
- Test offline operation in airplane mode after app-shell caching.
- Test iPhone Safari and Home Screen standalone mode when available.
- Never claim tests/builds passed unless actually run.

## 7. Key product decisions

| Decision | Current choice | Reason |
|---|---|---|
| App type | PWA | Free personal iPhone installation without Apple signing renewals |
| Frontend | React + TypeScript + Vite | Maintainable web stack |
| Local database | IndexedDB | Local structured data and image blobs |
| Offline | Service worker + Cache Storage | App shell works offline after initial caching |
| Core data | Local-first | Privacy and no mandatory backend |
| Feature order | Wardrobe/outfits → generator/packing/stats → AI styling → try-on | Practical value first |
| Hosting | Free static HTTPS hosting | Needed for initial installation, not for ongoing core offline use |

## 8. Decision log

Append dated entries only for meaningful decisions that change product behavior, architecture, privacy, or scope. Do not record every small implementation detail.

- 2026-12-18: Chose an offline-first PWA instead of native SwiftUI to avoid Apple Developer fees, annual renewals, and seven-day signing refreshes.
- 2026-12-18: Chose React + TypeScript + Vite, IndexedDB, service-worker caching, and free static HTTPS hosting for initial installation.
- 2026-12-18: Prioritized wardrobe inventory and saved outfit creation first; generator, packing, and statistics second; AI styling third; virtual try-on fourth.
- 2026-12-18: User plans to develop with Claude first and switch to Cursor when Claude Pro usage limits are reached. Project files, not chat history, must carry context between agents.
- 2026-12-18: Using Dexie 4 over raw IndexedDB for explicit schema versioning/migrations, transactions and live queries. Schema changes must add a new `version(n)` block; never edit an existing one.
- 2026-12-18: Item metadata (`items`) and photo blobs (`images`) live in separate tables; each item stores the untouched original plus a 480px JPEG thumbnail for grids.
- 2026-12-18: Service worker via `vite-plugin-pwa` in `prompt` mode — the user chooses when a new version activates, so updates never interrupt unsaved work.
- 2026-12-18: TypeScript pinned to 6.0.x because typescript-eslint does not yet support TS 7.
- 2026-12-18: The bottom tab bar only lists destinations whose features work; no placeholder tabs. It appears once a second destination (Outfits) exists.
- 2026-12-18: The user's own roadmap summary puts offline support, Home Screen install and backup/restore in a final "Polish and deployment" phase, and labels AI styling Phase 3 with try-on included. `AGENTS.md` keeps PWA/offline basics from the start and backup as a requirement. Resolution for now: PWA basics stay in from the start (already cheap and working); backup/restore must exist before the user relies on the app with real data. Confirm with the user if this ordering should change.
- 2026-12-18: Outfits store an ordered list of item ids; a piece's slot (outer/mid/base/bottoms/shoes/accessories) comes from the item's layer, else its category. Deleting a wardrobe item removes it from all outfits atomically; the outfits are kept (even if empty) so the user decides. Outfits can't reference items that don't exist.
- 2026-12-18: Backup is a single self-contained JSON file (versioned, photos base64-embedded). Restore replaces all data after a confirm (no merge) and is atomic. Export uses the share sheet on iPhone (Save to Files) and a download elsewhere.
- 2026-12-24: Categories extended to hats, tops, belts, bottoms, outerwear, shoes, accessories, other (user-specified order: hat first, belt between tops and bottoms). Outfit slots gain hat (top) and belt (between base layer and bottoms). Layer only applies to tops/outerwear/other.
- 2026-12-24: Users can add custom color names; colors show swatches (known palette, else valid CSS color, else neutral dot).
- 2026-12-24: Automatic background removal is a dependency-free on-device heuristic producing a transparent PNG `cutout` stored alongside the always-preserved original; default on, user can turn it off per photo. An ML segmentation model was not added (size/offline/dependency tradeoff) — revisit if heuristic quality is insufficient on real photos.
- 2026-12-24: App updates do not delete wardrobe data (IndexedDB persists across service-worker updates; schema changes are migrated). Changing the hosting URL/origin would start with empty data — requires backup/restore. Save photo / Save all photos to the camera roll added as an optional extra copy, not the primary preservation mechanism.
- 2026-12-24: Outfit thumbnails are an arrangeable flat-lay collage. Layout is an optional per-outfit field (fractions of a 3:4 board); absent means automatic head-to-toe arrangement. No Dexie schema bump (non-indexed field); backups carry layouts.
- 2026-12-24: "Generate outfit" is a rules-based, offline random generator with an injected RNG (testable). It uses only owned items, needs at least a top or bottoms, honors season/style filters, exclusions and locks, avoids recent repeats when possible; saved results are ordinary outfits tagged `generated`.
- 2026-12-24: Manual crop is nondestructive: the crop rect is stored with the image and the original is never modified. Crop is applied before background removal (so cropping out a busy background helps the heuristic). A cropped JPEG is stored only when there is no cutout; display order is cutout → cropped → original.
- 2026-12-24: Freehand trace crop: the traced outline (photo fractions) is stored with the image; the result is a transparent PNG in `cropped`. A trace replaces both the box crop and background removal for that photo (switch disabled). Original always kept.
- 2026-12-24: User completed the Phase 1 iPhone device test (reported by the user).
- 2026-12-24: Insights is a third tab computed live from local data (no stored stats). Multi-valued attributes (colors/seasons/styles) show percent of all items, so rows may exceed 100% in total; this is stated in the UI.
- 2026-12-24: AI styling direction (research in `docs/ai-styling-research.md`): no LLM on the critical path. Build a deterministic offline stylist behind a `StylistProvider` interface first; optional providers later (opt-in small WebGPU model, user's own Ollama via Tailscale HTTPS, iOS Shortcuts Apple Intelligence bridge, explicit opt-in API key). All suggestions validated against real item IDs. Native app without a paid account is not viable.
- 2026-12-24: Smart stylist v1 is offline and rules-based. Styling knowledge lives in a versioned JSON rules file researched from public style guides (summarised in our own words, sources listed) and validated on load; the engine never invents items (ids validated). Feedback is stored locally (Dexie v3) and in backups. Suggestions only claim a "tonal" look when ≥2 pieces share the color.
- 2026-12-24: "Revert to original" restores the untouched photo and turns background removal off for that item (the per-device default is unchanged).
- 2026-12-24: User dropped packing lists from the roadmap. The 4th tab is now Plan (week planner). Order of tabs: Wardrobe, Outfits, Plan, Insights.
- 2026-12-24: Detected colors are suggestions, not stored data: auto-filled only when the user hasn't chosen colors; never overwrite user choices.
- 2026-12-24: "Pieces to buy next" uses a separate versioned staples catalog (staples.json) and only counts combinations with owned items; no shopping links or network.
- 2026-12-24: Outfit ratings reuse the stylistFeedback table (prompt marker `outfit:<id>`), so no schema/backup change; worn-outfit ratings count double and decay with a 90-day half-life.
- 2026-12-24: Dexie schema is now v4 (plans). Backup format stays version 1 with optional additive fields (stylistFeedback, plans).
- 2026-12-24: "Plan my week" fills a week's chosen days with styled looks stored directly on the day plan (`DayPlan.itemIds`) instead of creating saved outfits, so the Outfits list isn't flooded; the user can promote a day with "Save as outfit". Already-planned days are kept unless the user chooses Replace. Variety rules relax gracefully for small wardrobes rather than failing.
- 2026-12-24: Crop eraser stores strokes (original-photo fractions) and re-applies them last on every reprocess; erased photos are always PNG. Originals untouched.
- 2026-12-24: "My style": Pinterest can't be read directly (API needs OAuth/app approval; static PWA blocked by CORS), so inspiration comes from user-imported pins/screenshots analysed on device (downscaled copies only). Style profile is a separate scoring component; explicit prompt words always override it; survey this-or-that picks are stored as ordinary 👍/👎 feedback. Dexie schema v5.
- 2026-12-24: First online feature, requested explicitly by the user: one-time, user-triggered AI analysis of the style album with Claude (claude-opus-5-6) using the user's OWN Anthropic API key (bring-your-own-key, no backend). Consent shown before every run; only downscaled album photos + a text wardrobe list are sent (no wardrobe photos); results stored locally on `profile.ai` and used offline. API key and other device settings are never included in backups. Store scraping and 3D try-on were rejected (ToS/CORS/feasibility); size-chart fit matching and store search links remain candidate ideas.
- 2026-12-24: Album analysis can also run free on the user's own computer (Ollama vision model, reached from the iPhone via Tailscale HTTPS). Provider choice is a device setting; the analysis provider stays behind `StyleAnalysisClient`. Local is the default choice offered first in the UI.
