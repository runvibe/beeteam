# Note cards and manual creation — implementation and verification

Date: November 30, 2026. Branch: `codephi-atualizacao-da-branch`. Baseline: `04bfb50`.

## Delivered behavior

- Dedicated creation pages for agents, teams, boards, tasks and notes. Global and contextual actions, inline validation, dependency creation with return to the parent draft, PT/EN and mobile layouts. No creation starts a provider turn or task execution.
- Manual tasks preserve explicit author, executor and real project scope. Effective board autonomy must be loaded and shown before submission, and a concurrent mode change requires confirmation again. Teams/tasks use the scoped direct-human contract; legacy HTTP/MCP callers retain their existing behavior.
- Notes have independent Markdown content and lifecycle. Mixed board queries paginate one SQL union, keep note/task counts distinct, preserve the legacy task-only view, and explain filters that exclude notes. Archived notes open read-only and can be restored to an active column.
- Milkdown 7.23.1 visual editor and CodeMirror 6 source editor, with formatting, keyboard/slash commands, tables, checklists, safe paste and non-executing previews. Unsupported source, including HTML, frontmatter and WikiLinks, stays intact in source mode.
- Autosave uses a single immutable pending envelope, exact version/idempotency replay, conflict comparison and durable drafts. Browser drafts have one editing owner per API/draft via Web Locks; duplicate tabs wait for takeover. Creation receipts prevent an acknowledged or uncertain creation from being submitted as a new resource.
- Web recovery lists and the native bridge return paged metadata, never bulk bodies or pending requests. Native metadata sidecars avoid reading other draft bodies. Full drafts are loaded by ID; native files use atomic replacement, installation/profile isolation and private Unix modes. A bad metadata file does not hide healthy siblings.
- Session context actions now have compact spacing, smaller text/icons and a narrower menu, separate from the filter/grouping panels.

## Compatibility decisions

- Portable format 2 requires every current record group, including notes; format 1 keeps its historical missing-group compatibility. Four driver pairs preserve raw note/replay data.
- New resumable note and direct-human creation receipts do not expire with ordinary transient replay records. Existing snapshots are not rewritten.
- Notes permit 262144 UTF-8 bytes and 256 Unicode title characters; U+0000 is rejected consistently because PostgreSQL JSONB cannot represent it. No truncation or replacement occurs. Default HTTP JSON cap is 2 MiB for escape overhead; explicit installation limits remain authoritative.
- Draft envelopes have an 8 MiB limit. Native discovery uses pages of 100 summaries and per-ID body reads; compact acknowledged receipts contain no authored text. Web editing requires Web Locks (modern browsers in a secure context, including loopback). The native main window has its own origin/window restriction.

## Verification record

Validation used the final reviewed sources and isolated databases.

| Check | Result |
| --- | --- |
| Rust build, MCP feature | `cargo build --locked --features mcp -j1` passed |
| Full Rust suite, SQLite | 409 tests passed (`cargo test --locked --features mcp -j1 --no-fail-fast -- --test-threads=2`) |
| Full Rust suite, PostgreSQL 18 | 409 tests passed with the same command and isolated PostgreSQL 18 |
| Transfer driver matrix | Six tests passed, including all four driver pairs |
| Full frontend suite | 216 files and 1225 tests passed |
| TypeScript / production frontend build | `npm run build` passed |
| i18n audit | 332 files; zero unresolved/stale entries |
| Desktop compilation and tests | Four tests passed, including exact main-window origin restrictions |
| Embedded production packaging and deep links | Refreshed isolated production artifact; all six embedded frontend tests passed |

### Browser evidence

All browser mutations used `.local/notes-qa/integration.sqlite` through an isolated API at port 59879 and Vite at 5187. The configured integrated provider runtime was disabled. The running user's desktop app and product database were not restarted or modified.

- Manual UI created agent, team, board with five explicit columns, and task with real project directory. Canonical destinations and the board task were visible. Mobile form draft survived reload at 390 px with no horizontal overflow or page errors. Script: `.local/notes-qa/manual-smoke.cjs`; captured result: `.local/notes-qa/manual-result.json`.
- Notes: deliberately dropped a committed creation response, edited the local buffer, reloaded, retried identical key/payload, and observed one note. Visual edits saved; mode changes preserved server version. A second tab hit a real 412 and required explicit resolution. Move/archive/restore/delete completed and final GET returned 404. Script: `.local/note-browser/integration-smoke.mjs`.
- Two tabs sharing an unsent draft had one writer, one stable creation key and one persisted note; the waiting tab took over the receipt. A lost DELETE response kept the editor read-only, survived reload/GET404 and replayed the original key/version. Script: `.local/note-browser/review-regression.mjs`.
- Editor at 390 px passed light/dark, heading rules, slash search, interactive checklist, source mode and protected unsupported syntax. A 256 KiB paragraph mounted in roughly 1.5–2 seconds cold in Vite development; input-to-buffer was approximately 48–73 ms. This is a development measurement, not a production performance guarantee.

### Review and limits

Backend/native, manual creation, editor and final integration reviews approved the implementation. The final editor regression confirms that failed removal does not claim successful discard and reopening an unsent draft produces no HTTP submission until explicit Save. Review records are retained in the local execution ledgers.

The actual user's desktop restart and a physical OS IME composition session were not exercised; controller IME behavior and reopening native storage were tested. Unix permission tests are conditional and were not executed on this Windows host. Vite retains the existing non-module theme-init warning and large chunk warnings; the editor is loaded on its dedicated route rather than by board lists.

The unrelated pre-existing `docs/plans/bee-team-desktop.md` is excluded from this change.

Authoritative final logs: `.local/notes-cargo-test-sqlite-final.log`, `.local/notes-cargo-test-postgres.log`, `.local/notes-frontend-tests-complete.log`, `.local/notes-frontend-build-complete.log`, `.local/notes-i18n-complete-valid.log`, `.local/notes-desktop-tests.log` and `.local/notes-embedded-tests-final.log`. An earlier SQLite run overlapped source changes and was superseded by the complete passing final run. A redundant second PostgreSQL run was stopped after the full stable-source PostgreSQL run had passed.
