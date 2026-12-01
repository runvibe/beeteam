# Free board texts — delivery evidence

Implemented on `codephi-atualizacao-da-branch`. Tests use isolated SQLite files; the existing desktop profile and product database are preserved.

## Verified behavior

- Board text CRUD, version conflicts, idempotent replay, pagination and Unicode previews through shared HTTP/MCP services.
- Atomic text-to-note conversion, undo/redo retaining the same note identity, and protection against undo after independent note edits.
- Transfer format 3 retains text records and private conversion receipts; validation rejects cross-board receipt references. SQLite-to-SQLite round trip passed.
- Browser creation/autosave, direct handle drag, conversion and undo/redo passed without page errors.
- Lost create response followed by newer typing and reload recovered the latest content with one server record and the original idempotency key.
- Two browser tabs share a board editing lease: the second remains read-only until the owner closes. Read-only refresh never writes the owner's recovery files.
- A 1000-text browser fixture loaded in 2230 ms: 48 initially mounted items, three summary requests, no full-document requests or editors. Fit mounted lightweight items only.
- Regression coverage includes IME completion, Ctrl/Cmd+Enter, blank draft removal, delayed-operation history, accepted remote base invalidation, clean-cache reconciliation, and maximum-length punctuation conversion.

## Explicit limits

Final verification: frontend 246 files / 1340 tests passed; TypeScript and i18n audit passed. `cargo build --locked --features mcp` passed; 102 library tests and 10 selected board-text/transfer integration tests passed. Desktop tests passed (4/4). Changed source modules remain below 1000 lines.

Desktop build passed and the application was restarted with the existing `desktop.env` profile after a SQLite backup. The new Bee Team window was responding, health returned HTTP 200, and the served embedded index matched the freshly staged build. Interactive user acceptance remains pending.

PostgreSQL 18 and the four-driver transfer matrix could not run because the isolated WSL instance failed with `Wsl/Service/CreateInstance/E_FAIL`. The host PostgreSQL 17 was not used. These results do not constitute PostgreSQL acceptance.

Native build/restart and the user's interactive desktop acceptance are distinct from isolated browser checks. Undo history is session-only. Browser ownership is held for the tab lifetime, including navigation; concurrent editing of different text blocks in the same board from two tabs is intentionally unavailable.

The existing selected branch was retained to preserve runtime continuity; unrelated untracked documentation was excluded from commits. No deployment or push is part of this delivery.
