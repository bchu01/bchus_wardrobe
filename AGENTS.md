# AGENTS.md --- Wardrobe PWA

## Mission

Build a polished, mobile-first, offline-first Progressive Web App for
personal wardrobe management. Target iPhone users installing from Safari
via Share → Add to Home Screen. The installed app should launch in
standalone mode and core features must work offline after the initial
HTTPS visit and successful caching.

This is a PWA, not a SwiftUI app or native wrapper. The user wants to
avoid paid Apple Developer membership, annual renewals, and seven-day
signing refreshes.

## Product principles

-   Solve the core problem first: let users see what they own and create
    outfits without searching their physical wardrobe.
-   Visual-first: clothing photos are the primary content.
-   Clear UX: every screen has an obvious purpose and primary action.
-   Local-first: wardrobe data and photos stay on-device by default.
-   Incremental delivery: finish and test each phase before starting the
    next.
-   Build a maintainable product, not a disposable prototype.

## Preferred technology

-   TypeScript with strict mode.
-   React and Vite (or an equivalent lightweight modern toolchain).
-   IndexedDB for structured records and image blobs; Dexie is
    acceptable if it provides meaningful value.
-   Service worker for app-shell/static asset caching.
-   Web App Manifest and installable app icons.
-   Responsive mobile-first CSS; use CSS modules or a similarly
    maintainable approach.
-   Native browser camera/photo input (`input type="file"`,
    `accept="image/*"`, `capture="environment"` where appropriate).
-   Static HTTPS hosting for initial installation; choose a free option
    where practical.
-   No mandatory backend, account, cloud database, paid API, analytics,
    or subscription.

## Feature roadmap --- implement in this order

### Phase 1: Essential MVP

1.  Digital wardrobe:
    -   Add clothing by camera or photo-library import.
    -   Crop/adjust images where practical.
    -   Create, view, edit, search, filter, and delete items.
    -   Categories: tops, bottoms, outerwear, shoes, accessories, other.
    -   Layers: base, mid, outer.
    -   Attributes: color, season, style, custom tags.
    -   Consistent visual grid, item details, useful empty states.
2.  Outfit creator:
    -   Select owned items and compose a visual outfit.
    -   Organize pieces by role/layer.
    -   Add, remove, and replace pieces.
    -   Save, name, tag, edit, duplicate, reopen, and delete outfits.

Phase 1 is complete only when a user can add real clothing photos,
browse/manage items, create and save outfits, close/reopen the app
without losing data, and use these core flows offline after caching.

### Phase 2: Everyday convenience

-   Rules-based random outfit generator using only owned items.
-   Respect categories/layers; allow shuffle, exclusions, and
    occasion/style/season filters.
-   Avoid recent repeats where practical; save generated outfits.
-   Packing lists from wardrobe items and saved outfits; organize by
    day/category; checklist and progress; edit/duplicate/reuse.
-   Wardrobe insights: total count and breakdowns by category, color,
    season, and style; clear charts and percentages; update from actual
    data.

### Phase 3: AI styling

-   Personalized outfit suggestions based only on actual wardrobe item
    IDs.
-   Natural-language prompts such as "style these pants," "create a
    minimalist look," or "suggest a dinner outfit."
-   Consider color coordination, style, layering, season, occasion,
    preferences, and saved looks.
-   Show actual wardrobe images; never invent owned items.
-   Regenerate, replace individual pieces, save, and give feedback.
-   Prefer on-device inference or user-controlled local models. No
    silent upload or paid/remote API dependency. Keep AI behind
    replaceable interfaces.

### Phase 4: Virtual try-on

-   Optional try-on from a user-provided full-body photo and selected
    wardrobe garments.
-   Preserve garment identity as accurately as possible.
-   Clearly state results are visual approximations, not fit guarantees.
-   Investigate browser/on-device feasibility first. High-quality try-on
    may exceed iPhone browser memory/compute limits.
-   Never upload personal photos without explicit consent. If reliable
    offline try-on is impractical, document this and keep it optional;
    do not compromise the core app.

## PWA and offline requirements

-   Valid manifest: name, short name, icons, theme/background colors,
    `display: standalone`, start URL and scope.
-   Service worker precaches the app shell and versioned static assets.
-   Core screens, styles, scripts, fonts, and icons must not depend on
    CDNs or remote resources.
-   Use IndexedDB for clothing records, outfits, packing lists,
    preferences, and image blobs.
-   Use Cache Storage for static app assets, not as the main user-data
    database.
-   Handle service-worker updates carefully; notify users when an update
    is ready and protect unsaved work.
-   Test in airplane mode after initial installation and full caching.
-   Initial installation/service-worker registration requires an HTTPS
    origin. No server should be required for core app use after caching.
-   Browser storage is not absolutely permanent: users can clear site
    data and exceptional OS storage reclamation is possible. Provide
    robust export/backup and restore, and explain this honestly in-app.
-   Never claim data can never be lost.

## iPhone UX and browser constraints

-   Design for iPhone Safari and Home Screen standalone mode.
-   Respect safe areas with `env(safe-area-inset-*)`.
-   Touch-friendly controls, no hover-dependent interactions, accessible
    tap targets.
-   Support portrait layouts and common iPhone viewport sizes.
-   Provide camera and photo-library options; handle permission denial
    and browser differences.
-   Do not assume native APIs, background tasks, persistent processes,
    or unrestricted filesystem access.
-   Test dialogs, scrolling, navigation, keyboard behavior, and image
    import in standalone mode.

## Architecture and project structure

Organize by feature and responsibility. Suggested starting point: -
`src/app/` --- composition, routing, providers. - `src/core/models/` -
`src/core/storage/` - `src/core/services/` - `src/core/utils/` -
`src/core/design-system/` - `src/features/wardrobe/` -
`src/features/outfits/` - `src/features/packing/` -
`src/features/insights/` - `src/features/ai-styling/` -
`src/features/virtual-try-on/` - `src/features/backup/` -
`src/components/` - `public/` --- manifest, icons, service worker
assets. - `tests/`

Adapt the structure to real needs; do not create empty folders or
unnecessary abstractions.

### Architecture rules

-   Separate presentation, domain/business logic, and persistence.
-   Keep React components focused and composable; move complex logic
    into domain services.
-   Use TypeScript strict mode and meaningful types; avoid `any`.
-   Use interfaces at meaningful boundaries (storage, image processing,
    outfit generation, AI), not for every class.
-   Keep storage behind repository/service boundaries.
-   Use explicit IndexedDB schema versioning and migrations.
-   Use stable IDs and explicit relationships between clothing, outfits,
    and packing lists.
-   Avoid circular dependencies, global mutable state, duplicated logic,
    giant components, and premature abstraction.
-   Keep AI/model providers replaceable.
-   Handle errors explicitly; never swallow exceptions.
-   Keep expensive image work off the main UI thread where practical
    (e.g. Web Workers).
-   Revoke object URLs when no longer needed.
-   Use accessible labels, sufficient contrast, keyboard support where
    relevant, and reduced-motion preferences.
-   Do not add dependencies without a clear reason.

## Data and image handling

-   Store records and image blobs in IndexedDB; keep metadata separate
    from blobs where practical.
-   Generate thumbnails for grids; do not load every full-resolution
    image at once.
-   Preserve originals during nondestructive edits.
-   Handle missing/corrupt files and storage failures gracefully.
-   Provide safe deletion/replacement and complete backup export/restore
    including images and relationships.
-   Validate backup files and handle corrupt/partial imports safely.
-   Never include personal wardrobe photos in source control, logs,
    analytics, or test fixtures.

## UI direction

-   Minimal, sophisticated fashion/lifestyle aesthetic.
-   Restrained neutral palette, strong hierarchy, generous whitespace,
    consistent spacing.
-   Clothing images are the visual focus.
-   Four primary destinations: Wardrobe, Outfits, Packing, Insights.
-   Keep AI styling within Outfits where practical; expose try-on from
    outfit preview.
-   Prominent Add Clothing, Create Outfit, Generate Outfit, and Create
    Packing List actions.
-   No fake sample items in the real wardrobe; demo data, if any, must
    be clearly labeled and removable.
-   No decorative controls or placeholder buttons that imply nonexistent
    functionality.

## Outfit generation rules

-   Use only owned items.
-   Respect category roles and optional layer metadata without assuming
    every user owns every category.
-   Allow incomplete/unconventional looks when explicitly requested.
-   Make generation logic deterministic/testable by injecting a random
    source.
-   Avoid repeats when practical without making generation impossible
    for small wardrobes.
-   Basic generator must be rules-based and offline.

## Privacy and AI

-   Keep user data local by default.
-   Never transmit wardrobe data/photos without explicit informed
    consent and clear disclosure.
-   AI is not an MVP blocker.
-   Recommendations must reference real wardrobe item IDs.
-   Handle device/model/memory limitations and inference errors.
-   Do not present virtual try-on as reliable sizing or fit prediction.
-   If offline AI is not feasible, explain the tradeoff and keep the
    feature optional.

## Testing and definition of done

Test: - Categorization and metadata. - IndexedDB persistence and
migrations. - Image import, thumbnails, replacement, deletion. - Outfit
compatibility/generation. - Packing behavior. - Statistics
calculations. - Backup/restore. - Service-worker install, update, and
offline launch.

Before completing a phase: 1. Run lint and TypeScript checks. 2. Run
unit/integration tests. 3. Build production assets. 4. Test end-to-end
workflows. 5. Test airplane-mode operation after caching. 6. Test iPhone
Safari and Home Screen mode when available. 7. Verify data after
close/reopen. 8. Test empty states, permission denial, and failures. 9.
Fix regressions before expanding scope.

Never claim a test/build passed unless actually run.

## Coding-agent workflow

At task start: inspect the repository, read this file and project docs,
identify the current phase, and plan substantial changes before coding.

During work: preserve working behavior, make focused changes, add/update
tests, keep docs current, justify dependencies, and do not present
placeholders as finished features.

At task end: summarize changes, key files/decisions, actual
build/lint/typecheck/test results, known limitations, and current phase.

A feature is done when it works end-to-end, handles expected failures,
fits the design system, persists data, has appropriate tests, and does
not regress existing behavior. Prioritize a reliable offline core over
unfinished breadth.
