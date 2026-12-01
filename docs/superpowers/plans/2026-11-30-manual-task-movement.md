# Manual task movement

User decision: moving a task card is a manual organization change, without an execution summary.

## Contract and invariants

- Extend `moveTask` with explicit `manual: true`, declared human actor, expected version and UUIDv7 idempotency key. Ordinary moves keep their existing execution-summary restriction for status changes.
- Preserve progress, `currentSummary`, its authorship and all execution artifacts. Reject summary input on manual moves. Record the old/new column and insertion anchor in the task history with the manual marker.
- Keep board/status/archive and sibling-parent checks. Reordering never changes the task parent. Retain the original response for durable exact retries.
- Manual ranking preserves the full destination column's existing task order, including different parent groups. A non-null anchor must be a sibling; null appends to the whole column. This keeps the persisted position aligned with the insertion marker. Legacy non-manual ranking remains unchanged.
- HTTP and MCP use the same validation and service. Advertise `tasks.manual-move` for frontend compatibility. No migration or product-data reset.

## Board interaction

- Task cards use the existing full-card drag preview, faded source, column highlight and insertion marker.
- Notes and tasks retain their own order and insertion anchors. Only task siblings are valid task anchors; partially loaded columns must not append behind unknown cards.
- Suppress transient empty messages until movement and refresh finish. Archived/read-only cards cannot move.
- Persist the pending request before submission. Uncertain outcomes require explicit replay of the same payload, key and version, including after a remount/restart.

## Delivery and validation

1. Implement and test backend contracts, preserved execution state, history, version/idempotency failures and HTTP/MCP parity against isolated SQLite and PostgreSQL.
2. Implement frontend transport, recoverable task moves and shared board interaction; verify geometry, filtering, read-only behavior and retry recovery.
3. Verify native draft metadata without exposing the request body; regenerate contracts/catalog, update README, CHANGELOG and agent workflow guidance.
4. Review the integrated diff, run build/test checks, commit the scoped change and rebuild the desktop with its existing profile for user testing.

## Verification

- Full frontend suite: 221 files, 1,237 tests passed; production embedded build and i18n audit passed.
- Full Rust suite with SQLite and isolated PostgreSQL for driver-specific tests: 414 tests passed. The status/summary suite also passed all eight tests with PostgreSQL 18.
- Desktop build and four native tests passed. The running desktop reports `tasks.manual-move`, returns healthy status and serves the exact rebuilt frontend. It uses the existing desktop profile; no product database migration or reset was performed.
- Integration review found and resolved the mixed-parent ordering/preview mismatch. Physical mouse dragging in the native window was not separately exercised during this change; interaction behavior is covered by the component and geometry tests.
