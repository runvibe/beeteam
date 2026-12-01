# Grid surface drag and resize — delivery verification

Implemented through `73448e9`, following the surface-drag plan. Independent task reviews and the final integration review are clean after corrections.

## Delivered

- Task and note surfaces initiate drag after 6px; links, controls and non-primary buttons keep their behavior. Touch scrolls immediately; holding for 250ms arms dragging.
- Right, bottom and corner resizing, keyboard move/resize, and Small/Medium/Large shortcuts share the same geometry adapter. Neighbors participate even outside the mounted window. Escape restores the whole preview.
- Local schema v2 saves independent column-count variants. Migration preserves legacy dimensions, narrow Large intent, archived geometry, profile isolation, conflict replay and pending writes. Unknown versions and invalid v2 documents are not overwritten.
- Filters disable geometry editing. Kanban and task/note domain data remain independent. The status filter stays in the shared toolbar; the app analytics popup remains removed.

## Automated verification

- Stable full frontend suite: **236 files, 1,295 tests passed**. The subsequent final archived-height correction passed **46 focused tests across 12 files**, TypeScript and diff checks.
- `cargo test --locked --features mcp`: **421 tests passed**, using temporary SQLite databases and isolated PostgreSQL. `cargo build --locked` passed.
- Desktop tests: **4 passed** with embedded assets. Final embedded frontend generation passed through the distribution script, including TypeScript, production Vite output and the source/output manifest.
- i18n audit: **347 files**, no unresolved strings or stale exceptions. Modified grid source modules remain below 1,000 lines.

## Browser and WebView verification

- A 109-card isolated board passed mixed task/note surface drag, opaque preview/origin, Escape, reload, editor return and zero domain writes.
- A snapshot of 1,000 real isolated-board summaries passed bounded rendering (**20 mounted tiles**), last-card reachability, stationary edge autoscroll (**670px**), offscreen placement and stopped scrolling after release. No long tasks above 50ms were recorded during this gesture. The cached snapshot isolates interaction timing from API enumeration; it is not an API-loading benchmark.
- All resize edges, keyboard resize/move cancellation, responsive width restoration, Ctrl+link in a new tab, right click, filter blocking and width-change cancellation passed. Failed storage retained pending changes through editor navigation and explicit retry.
- Chromium CDP touch passed immediate native scrolling, hold-to-drag and direct edge resizing. An independently identified QA desktop executable also passed these touch gestures in **actual WebView2**, plus mouse drag/resize and native preference save/reload. Its process and WebView profile were isolated; the original desktop process was not restarted.
- Drag and resize passed at emulated CSS viewport/device-scale combinations equivalent to **125% and 150% zoom**. This verifies the resulting layout and pointer coordinates, not the browser's zoom-menu command. Light and dark screenshots were inspected. Native iOS link-callout presentation was not exercised.

## Execution decision

Drag and resize were implemented together because they share one gesture lifecycle. This avoids competing controllers, at the cost of a larger integration review.

Temporary test executables and debug symbols generated during verification were removed after completion to recover disk space. Product databases and the unrelated desktop plan were untouched. No push or product restart was performed.
