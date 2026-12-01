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
