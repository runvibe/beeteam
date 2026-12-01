# Unified board card order

User requirement: freely mix tasks and notes in every column, including before, between and after cards of either kind. Task parent relationships must not restrict board placement or change when a card moves.

## Implementation

1. Add a shared internal board rank and one ordering service for task/note placement. Preserve existing records and their displayed order until placement changes. Creation, restoration and status transitions place cards consistently; no migration/reset of product data.
2. Add `beforeCardId` to movement contracts and advertise `boards.mixed-order`. Generic anchors accept any active card in the destination board/column. Keep legacy anchors and pending requests compatible. Task moves remain explicit manual human organization without work summaries or progress changes.
3. Query and paginate the union by its common rank in both database drivers. Keep filters, counts and archive visibility consistent with the same ordering.
4. Use one drag geometry for all visible cards, with source and destination feedback and a clearly marked insertion space. Preserve exact request/key/version recovery and prevent appending behind unloaded cards.
5. Validate both interleaving directions, different task parents, cross-column movement, reload/pagination, lifecycle placement, stale versions, HTTP/MCP parity and execution-state preservation. Review, update documentation, commit and rebuild the existing desktop profile.

## Verification

- Complete SQLite test run: 418 passed; focused PostgreSQL coverage: 14 passed, including mixed pagination. Final root Cargo build passed.
- Frontend complete suite: 1,246 passed; final focused drag regression suite: 22 passed. TypeScript/Vite build and localization audit passed.
- Final embedded frontend and native desktop builds passed; four native tests passed.
- Real browser mouse gestures verified tasks between notes, notes between tasks, persisted order after reload and cross-column moves. A stable drop surface fixes native drop targeting when insertion changes layout. Stationary-pointer edge scrolling updates the insertion preview and stops after dropping.
- Updated desktop launched with its existing SQLite profile; health and mixed-order capability verified. Existing resource counts preserved; no product database reset or migration was needed.
