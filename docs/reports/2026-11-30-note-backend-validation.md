# Board notes and direct human creation

Verified on Windows with temporary SQLite databases and an isolated PostgreSQL 18 server on November 30, 2026.

## Behavior

- Both contract versions expose the same eight board-note operations. The MCP tools are `create_note`, `get_note`, `list_notes`, `update_note`, `move_note`, `archive_note`, `delete_note` and `list_board_cards`. Discovery advertises `boards.notes` and `creation.direct-human`.
- The mixed query filters and paginates a SQL union inside the read snapshot, orders notes before tasks and hydrates task relationships only for the selected page. Summaries read the stored plain-text excerpt and omit the Markdown body.
- All note writes use UUIDv7 idempotency keys. Edits, moves, archive/restore and deletion also bind the expected version into the request fingerprint. Retry returns the original snapshot even after a later mutation or archival of the declaring agent. Fresh agent writes still require an active agent.
- A pending local draft can outlive the standard 24-hour replay window. New snapshots retain a private marker for every note mutation, human UUIDv7 agent/board creation, and human UUIDv7 team/task creation using the direct confirmation branch. Expiry skips these snapshots, which can contain the original Markdown and remain part of portable backups. Existing snapshots keep their recorded metadata.
- Team and task creation require a UUIDv7 idempotency key when the caller supplies direct human confirmation. Legacy coordination contexts continue to accept their original keys. Only the team and task creation input contracts accept `source: direct-human`. Teams retain the declared actor and server receipt time. Task creation records the human actor and confirmation in the creation event while preserving the board's effective autonomy.
- Export produces portable format 2 with a full inventory, including notes, conversation history, session ledgers and execution intervals. Import accepts format 1 with an empty notes group supplied during staging. Both drivers enforce the board/status relation. User notes and tombstones on a seed board count as user data.
- The default HTTP JSON body cap is 2 MiB to accommodate JSON escaping of a 262144-byte note. An explicit installation cap still applies. Note titles and bodies reject U+0000 on both drivers. PostgreSQL JSONB cannot represent that code point. Other Markdown bytes, including mixed line endings, remain unchanged.

## Targeted verification

| Test | Observed result |
| --- | --- |
| Direct human context before implementation | Existing createTeam rejected the request because conversationRef was missing |
| notes_lifecycle | Passed on SQLite and PostgreSQL, including archived board guards, restoration in another column, immutable edit replay and stale versions |
| notes_http_mcp parity | Passed on both drivers, including HTTP/MCP replaying the same key and version, full UTF-8 byte limit and rejection of agent-declared direct confirmation |
| board_cards | Passed on both drivers with 25 notes and 25 tasks, a page crossing the group boundary, filtered counts, note movement and legacy board view |
| notes_persistence | Both drivers reproduced duplicate creation after simulated replay expiry before the fix. Both passed after the fix, including cross-board foreign keys and deleted-board visibility |
| notes_transfer | Passed format-1 and format-2 inventory checks |
| transfer_roundtrip | Six tests passed, including all four driver pairs with Markdown, version and tombstone fixtures |
| Native local draft library tests | Both tests passed |
| Type generation | Produced 114 Kanban schemas, 45 RA schemas and one system schema |

The full workspace runs also cover the explicit smaller HTTP cap, worst-case JSON escaping, transfer guards on a pristine seed board, stalled uploads, and cancellation while waiting for the PostgreSQL writer lock. Their results belong to the integrated verification report.


## Review regressions

The HTTP/MCP regression covers UUIDv4 rejection for direct team and task creation, legacy task creation with UUIDv4, and receipt replay by an archived note author. It also checks collision detection and rejection of fresh writes by that author. Archive tests remove whole history groups from both the manifest and the payload. Format 2 rejects each omission, and format 1 retains its historical compatibility rules.
