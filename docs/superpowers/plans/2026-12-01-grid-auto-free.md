# Parallel Auto-organize and Free canvas implementation plan

> Use superpowers:subagent-driven-development. The user approved the two-mode design in conversation and requested implementation.

**Goal:** Independent Auto-organize and Free layouts for the same board cards, including animated automatic placement and a zoomable free canvas.
**Architecture:** Retain automatic column variants and add a separately persisted world-coordinate canvas/camera to local preferences. Shared card rendering and enumeration, distinct geometry and interaction modules. Native DTO/service/repository and browser CAS preserve both mode states.
**Tech Stack:** Existing React, TypeScript, motion, headless react-grid-layout and Tauri/Rust. No new dependencies.

## Binding design
- Toolbar below/alongside Kanban/Grid: Auto-organizar | Livre (only in Grid). Mode persists per board/profile.
- Auto: nearest occupied neighbor edge/cell placement, consistent12px gaps, no overlaps. Never leave an arbitrary empty drop location separated from every card when others exist. Animate displaced cards to preview/committed positions (150–200ms, reduced-motion respected); keep opaque pointer preview and origin/destination. Resize continues existing behavior. Preserve existing layouts until explicit editing.
- Free: signed world pixel coordinates, no automatic displacement or snapping. Overlap permitted; manipulated card comes forward. Independent resize dimensions, minimum240x180, maximum2400x2000. Links/controls remain interactive; pointer threshold6px, touch hold250ms for card drag. Cancel returns all changes, suppress compatibility click, stable UUID and scale-aware deltas.
- Blank canvas drag pans; ordinary wheel/trackpad scroll pans; Ctrl/Cmd+wheel zooms around cursor. Buttons minus/percent/plus,100%,Fit all; zoom0.001–200% (Fit must encompass the bounded canvas). Keyboard equivalents for card move/resize and camera controls; Escape cancels. Zoom changes only camera, never stored card dimensions. Fit uses current visible active cards, padded48px, bounded scale. Empty canvas fit resets camera.
- Save camera (screen translation x/y +scale), free positions/dimensions/z order and automatic column variants independently. First Free entry derives once from complete automatic geometry and measured width; further switching never recopies. Reopening preserves mode/camera/layout. New cards receive deterministic nonoverlapping initial placement without moving saved cards. Archived UUIDs remain retained; no absent or unauthorized cards render.
- Layout operations never alter title/content/status/domain data. Same card content is shared between modes. Keep current filters in toolbar and block card geometry edits under filters; allow camera navigation. Preserve local errors/explicit retry/navigation recovery, version CAS reapplication and installation/profile isolation.
- Schema v3 reads v1/v2/v3; preserve automatic map/legacy fields. Reject unknown future/invalid v3 without overwrite. Modes mutate only their own state, including CAS retries. Camera operation must not overwrite another card mutation.
- Virtualize Free by transformed viewport (overscan plus focused/active card); all active IDs remain in model. No complete note/document fetching per card. Safe finite numeric bounds, signed coordinates limited ±1,000,000; native/browser validation parity.
- No source file >1000lines. Keep DTO/service/repository layering. No product database resets, process restart or push. Preserve untracked docs/plans/bee-team-desktop.md.

## Task 1: Independent persistence and geometry
- [x] Add failing tests for v2→v3 migration, mode independence, one-time Free initialization, negative coords/zoom validation, archived retention and camera/card concurrent intent replay.
- [x] Implement free geometry/preferences module and operations in board-grid; extend order.ts and native DTO/repository validation, keep existing use-preferences queue.
- [x] Pure helpers for initialization, free operation application, fit/cursor zoom and viewport culling; export explicit UI contracts.
- [x] Focused frontend/native preference tests and typecheck; commit and report.

## Task 2: Modes, canvas and animated automatic placement
- [x] Share card markup/menus, collection and toolbar; separate Free canvas, pointer/camera hooks, and Auto placement/animation. Wire persisted mode and guarded first initialization only with full collection/measured width.
- [x] Implement exact interactions and scale-correct pointer/resize/keyboard/cancel/filtered behavior; nearest-neighbor auto drop and reduced-motion animation.
- [x] Test links, navigation, cancelled gesture/mode switch, same-frame release, zero domain writes, zoom anchor, no cross-mode mutation, viewport culling and reload.
- [x] PT/EN translations, README/CHANGELOG; focused tests/typecheck/i18n; commit/report.

## Task 3: Integrated verification
- [x] Independent task and final review, real browser/native persistence tests with isolated data,1000-card bounded DOM, both mode round trips.
- [x] Stable full frontend suite, embedded build, cargo build/library tests and desktop tests; full PostgreSQL integration blocked by WSL startup failure (see evidence). Monitor disk; no simultaneous source edits during full suite. Commit evidence.
