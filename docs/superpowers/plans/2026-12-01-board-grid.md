# Board Grid Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Deliver the approved independent Grid view with mixed cards and individual sizes.

**Architecture:** A pure order/layout module and preferences adapter feed a paginated grid controller. Native preferences use a dedicated scoped host command and repository, following the existing local-drafts origin boundary; browser preferences use transactional IndexedDB. Neither adapter mutates domain cards.

**Tech Stack:** Existing React, TypeScript, Radix, Motion, Rust/Tauri; no new dependency required.

**Spec:** docs/superpowers/specs/2026-12-01-board-grid-design.md

## Global Constraints

- Keep task/note status, parent, progress, currentSummary and Kanban boardPosition unchanged by grid operations.
- Preserve the current visual tokens, solid cards and compact menus; support both themes and reduced motion.
- Width unit 240px, row 180px, gap 12px. Small 1x1, medium 1x2, large 2x2; one column below 768px. Stable packing without dense backfill.
- Local preferences only, scoped to API connection/profile plus board UUID. Native persistence must survive ephemeral port changes.
- Preserve unrelated docs/plans/bee-team-desktop.md; no product data reset, no app restart merely to validate packaging.
- All source files under 1000 lines. Routes/commands only adapt DTOs to services; persistence stays in repositories.

## Review Focus

- Partial page failures must not delete preferences or allow incomplete reorder.
- Native origin changes across launches must preserve profile isolation and deny other origins.
- Mixed-size row gaps and placeholder displacement must not produce a different drop result than the preview.
- Concurrent preference writes must reapply operations without losing unrelated changes.
- External disappearance/filtering must not mutate domain cards or resurrect hidden cards.

### Task 1: Complete vertical Grid feature

**Files:** New frontend/src/features/board-grid/ modules for order, layout, data, persistence hook, card presentation, gestures and CSS; frontend/src/state/board-view-preferences.ts with adapters/tests; update frontend/src/features/boards.tsx and localized catalogs. Add dedicated native DTO/service/repository modules and desktop command wiring for persistent local preferences, following existing local_drafts boundaries. Update README.md and CHANGELOG.md.

**Interfaces:** Preferences use schemaVersion=1, selectedView=kanban|grid, orderedCardIds:string[], sizeByCardId:Record<string,small|medium|large>, revision:number. Expose operation-based persistence (select view, reconcile IDs, move by UUID anchor, resize), with atomic revision handling. Grid accepts boardId, existing Filters/kind and readOnly. Scope native records with server draft_scope, never the ephemeral port; browser adapter keys by stable configured API origin/connection and board UUID.

- [x] Write failing pure tests for stable packing at small widths, UUID-anchor move, known order preservation, new IDs append, archive/restore preference retention and preference validation.
- [x] Implement pure modules and run their focused Vitest tests.
- [x] Write persistence tests for reload, corruption, concurrent operations, profile isolation and denied native origin; implement transactional browser/native adapters with cohesive DTO/service/repository layers. Never reuse draft content records for layouts.
- [x] Implement bounded complete enumeration of statuses and card summaries (four simultaneous requests maximum), cancellation, deduplication, partial failure/retry and refresh reconciliation. Test beyond first pages and interrupted requests. Disable organization until ready and while filters active.
- [x] Integrate compact Kanban/Grid switch, status filter and mixed-size solid cards. Preserve editor links, current creation/status workflows and task-only filter semantics. Persist selection, order, sizes and view scroll anchor without writing domain APIs.
- [x] Implement pointer/keyboard insertion, full-card preview, faded source, measured destination, edge autoscroll, cancellation, compact size menu and accessible move commands. Test mixed sizes, gaps, pointer capture, filtered state and external removal.
- [x] Run frontend focused tests, full suite, type/build and i18n audit. Run cargo build/test with isolated DBs as required. Exercise real browser pointer flows plus native persistence; inspect both themes and narrow layout. Evaluate 1000 summaries without truncation.
- [x] Update README/CHANGELOG, document verification and commit the feature.

### Task 2: Independent review and integration

- [x] Review the full committed diff against the spec and global constraints with a fresh reviewer.
- [x] Resolve material findings and verify affected tests; run final build if code changes.
- [x] Record final verification, preserve unrelated files and deliver a concise Portuguese result. Do not push unless requested.

## Execution record

- Task 1 implemented in 2783e68. Review requested five corrections: optional native storage startup failure, background refresh during gestures, cached scroll restoration, reflow geometry and final pointer release hit testing.
- Fix round 1: 5753b08 addressed all five; scoped review found two additional gesture regressions.
- Fix round 2: 6d18cfd preserved the active keyboard card across focus changes and refreshed pointer geometry after unrelated removal. Scoped review clean.
- Final review identified pending preference loss through navigation after a storage error. ec6a1bf retains pending controllers by installation/profile and board, releasing clean unused controllers. Final scoped review clean; no parked findings.

## Verification

- Full frontend suite: 231 files, 1,263 tests passed. Final focused preference/grid suite: 16 passed. TypeScript and localization audit passed.
- Full Rust suite with SQLite plus isolated PostgreSQL-specific cases: 420 tests in 80 result groups passed. The isolated PostgreSQL 18 instance was held in a foreground Docker session to prevent WSL idle shutdown. An earlier compile exhausted Windows paging capacity; the successful run limited Cargo to two jobs.
- Real Chrome mouse/keyboard tests on an isolated 109-card board verified mixed sizes, before-card insertion, solid pointer preview, origin marker, Escape cancellation, filters, reload persistence, narrow layout and both themes. Layout actions issued no domain writes and left Kanban responses unchanged.
- A forced browser preference-storage failure followed by note navigation, return and explicit retry preserved and saved the pending layout.
- A real 1,000-card fixture enumerated all pages, rendered 36 tiles initially, exposed the final item through scrolling and supported stationary-pointer autoscroll with offscreen placement. Initial enumeration took about 39.5 seconds against the existing debug API (approximately four seconds per 100-card request); this is a known large-board loading cost. Cards appear progressively and organization is enabled only after complete enumeration. Observed drag long tasks were 65-88ms under concurrent test/build load.
- Native persistence tests cover reopening, profile isolation, stale writers and recovering an unavailable storage path. Actual running WebView restart with a different port was not manually exercised; the existing app process and product database were left intact.
- Final build results are recorded in .local/grid-root-build-verified.log, .local/grid-package-final.log and .local/grid-desktop-verified.log. These local logs are verification evidence, not distributed assets.
- Final checks completed: `cargo build --locked` passed; the staged embedded frontend passed source/output hash validation with `BEE_FRONTEND_DIST=.local/distribution/frontend/dist`; all four desktop crate tests passed. Desktop tests used the checked-in favicon through a temporary TAURI_CONFIG icon override because this checkout has no default Windows ICO at desktop/icons/icon.ico.
- The running desktop executable was not replaced or restarted. The implementation and embedded assets are ready; updating the running app is a separate launch/build step.
