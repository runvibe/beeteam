# Free board drawing — validation, 2026-12-01

Implementation extends the existing Free canvas and board-text lease. No database resets, product seeds, task execution updates, or replacement editor library. Product profile is preserved; all UI fixtures use `.local/drawing-qa.sqlite` on an owned API process.

## Automated evidence

- Backend DTO contracts, SQLite object lifecycle/summary pagination, HTTP/MCP parity, raster validation, atomic upload replay and retained downloads passed during backend integration.
- Transfer format 4 validation, legacy format imports and SQLite→SQLite image/blob roundtrip passed. PostgreSQL >=18 and the other driver pairs remain unverified: the isolated Docker/WSL provider fails with `Wsl/Service/CreateInstance/E_FAIL`; no product database or older PostgreSQL was substituted.
- Native binary draft repository tests verify chunk replay, hash, scoped identities and read-after-atomic-commit behavior.
- Frontend controller tests verify durable-before-send, original uncertain envelope before newer geometry, incomplete strokes not published, history ordering and image asset identity through undo/redo.
- Focused integration: 14 files / 59 tests passed, including text regressions, canvas keyboard creation, geometry, transfer labels and localization parity. Full regression results are recorded below after execution.

## Browser scenarios

Chrome, Windows, isolated API and Vite. Created and saved shape, stroke, arrow, connector and PNG image with no browser runtime errors. Undid and redid the image without upload duplication or failed mutations. Existing text creation by Enter and literal content editing passed unchanged.

Created a connector bound to an existing note port, then dragged the card using its top handle. Its SVG path changed during the gesture; no connector mutation was sent. The card's content and execution state were untouched.

## Performance fixture

Owned isolated fixture: 1,000 cards (500 tasks / 500 notes), 1,000 text blocks and 1,000 graphical objects (400 shapes / 300 connectors / 200 strokes with 4,096 samples each / 100 images). Measurement uses a 1600×1000 Chrome viewport after loading, Fit and sustained pan. Thumbnail concurrency, full-document reads, animation frame intervals and long tasks are captured separately from initial server pagination.

## Environment and remaining acceptance

The first full Rust test link exhausted the disk. Removed only regenerable `target/debug/deps/*.pdb` files within this checkout (about 77 GB), preserved executables, source, databases and user files, then retried with one build job.

Physical stylus pressure, real-device touch hardware and user acceptance remain separate from synthesized/browser tests. No push or release publication is part of this task.

## Additional verified results

Production bundle, Ryzen 9 7900 / Windows / Chrome, 1600×1000: all 3,000 objects mounted after Fit, sustained pan p95 **18.8 ms**, **0 long tasks**, no full object reads, maximum one thumbnail request because the fixture shares one image asset. The bounded-loader unit test separately exercised 30 distinct assets and enforced eight concurrent downloads. Card summary pages were captured from the real isolated API and replayed for repeatable browser timing; initial backend pagination is excluded from these gesture numbers. Development React instrumentation exceeded the long-task threshold; production is the distribution measured here.

Browser recovery: reloaded during an unfinished pen stroke; no object was published until Save segment. Dropped the response after the server committed an image, edited its description, reloaded and observed replay with the exact same idempotency key followed by the newer description. Native desktop tests: 4/4 passed (command compilation and origin/profile infrastructure).

Full backend regression initially reported 406 passes and 35 failures: 32 require unavailable PostgreSQL/Docker, and 3 exposed outdated test expectations (tool count and manufactured legacy archive inventories). Those expectations are updated and rerun separately; no archive validation was relaxed. Root library tests: 102/102 passed.

## Final review and distribution validation

Fresh whole-branch review identified eight important findings. One regression-driven fix pass addressed remote changes during gestures, uncertain undo receipts and mutation blocking, interactive-content pointer capture, converted-text binding aliases, hidden target labels and filtered counters, persistent pen/keyboard shortcuts, scene-wide stacking order, and binary cleanup after manual retry. Reproduction tests failed before each fix and passed afterward; no minor findings were deferred.

Final frontend suite: **255 files / 1,368 tests passed**. Type checking and localization audit passed. Root `cargo build --locked --features mcp` passed; all eight focused drawing/assets/transfer/native-blob backend tests passed again. Updated MCP and legacy transfer expectations passed in a separate ten-test run; PostgreSQL-dependent tests remain limited as described above.

The reviewed production frontend was staged and the native desktop rebuilt successfully. In an isolated native WebView profile/database, a 787,252-byte PNG traversed the native chunk bridge and returned HTTP 201, with Saved visible and no JavaScript runtime errors. Screenshot inspected. No test data was added to the product database.

Execution decision: retained the user's selected branch and checkout for runtime continuity instead of creating a worktree; the cost is no worktree isolation. Unrelated `docs/plans/bee-team-desktop.md` remains excluded. No push or publication performed.

Original desktop profile restarted successfully: Bee Team window responding, embedded `/health` and `/app/` return HTTP 200. Original SQLite counts match the pre-restart snapshot exactly: 5 agents, 2 teams, 2 boards, 12 tasks, 3 notes, 1 board text and 5 managed conversations. A SQLite backup was created before replacing the executable.
