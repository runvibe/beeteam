# Auto-organize and Free board layouts

Implementation baseline: `521d522`; implementation and scoped review fixes through `913f4f6`.

## Delivered behavior

Grid exposes Auto-organize and Free modes for the same tasks and notes. Auto-organize places a dragged card near its neighbors and animates displaced cards for 180 ms, respecting reduced motion. Free preserves independent pixel positions and dimensions, supports overlapping cards, canvas panning and cursor-anchored zoom, and saves the camera separately from card geometry.

Preferences migrate to schema v3 on explicit changes. Switching modes never copies subsequent edits between layouts. Existing automatic layouts and archived card geometry are retained. Browser IndexedDB and native file preferences enforce the same schema and use the existing queued optimistic concurrency/retry flow. No domain schema migration or product data reset is involved.

## Interaction verification

Isolated browser fixtures exercised 109 mixed tasks/notes and 1,000 real isolated card summaries. Checks covered:

- Independent geometry in both directions, mode switching, reload, and initial Free seeding.
- Pointer move/resize, touch swipe-to-pan, touch hold-to-drag, and touch edge resizing.
- Keyboard move/resize, Escape cancellation, focus leaving a keyboard gesture, and menu focus restoration.
- Wheel pan, cursor-anchored zoom, 100%, Fit all, and wheel persistence during immediate mode switching.
- Filter restrictions, modifier-click links, editor navigation, dark theme, and reduced motion.
- Failed local storage followed by navigation and explicit retry, without losing the pending layout.
- Zero task/note domain mutations during layout operations.

With 1,000 cards, the default Free viewport mounted 20 detailed cards. Fit all mounted 1,000 lightweight cards with 2,000 DOM nodes; the largest observed long task was 107 ms. This is local QA evidence, not a universal hardware performance guarantee.

Local QA artifacts are under `.local/grid-auto-free/`, including `free-dark.png`, `fit-all.png`, and `auto-transition.png`; scripts are under `.local/note-browser/grid-auto-free-*.mjs`.

## Validation scope

- Focused board-grid tests: 58 passed across 13 files.
- TypeScript typecheck passed; translation audit covered 353 files with no unresolved or stale entries.
- Rust library tests with MCP enabled: 100 passed.
- `cargo build --locked` passed.
- Desktop tests: 4 passed.
- Embedded production frontend build passed.

- Full frontend suite: 239 files and 1,314 tests passed in 300.53 seconds on the stable `170f8bd` source tree. Final review then identified a Ctrl/Cmd+F shortcut conflict. The one-line guard in `913f4f6` preserves Ctrl/Meta/Alt browser shortcuts; its regression reproduced the failure before the fix. All 8 FreeCanvas tests and typecheck passed after this fix. The full suite was not repeated for this isolated guard.
- Isolated desktop WebView2 acceptance passed: native v3 migration, preserved automatic layout, Free drag/zoom, mode switching, and exact saved Free state after reload. CDP touch input separately verified swipe pan without card mutation and held-card movement of 40 x 30 world pixels, followed by native file persistence after reload. Screenshots: `.local/grid-auto-free/native.png` and `native-touch.png`.

PostgreSQL integration could not run because the local Ubuntu WSL instance failed to start with `Wsl/Service/CreateInstance/E_FAIL` (stage 2, error 6). No WSL repair/reset or product database operation was attempted. The changed native persistence uses local preference files and was covered by library tests; this does not constitute full PostgreSQL integration acceptance.

## Product decisions

- Free permits overlap and brings the manipulated card forward. This preserves arbitrary positioning without moving neighbors, at the cost of allowing cards to obscure one another.
- Fit all may zoom down to 0.001% so the bounded canvas can fit. Cards become too small to read at extreme zoom and require zooming back in.

The existing product process is preserved. Implementation does not imply that the user's running desktop process has loaded the new version.
