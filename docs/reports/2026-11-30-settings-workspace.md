# Dedicated settings workspace

The user requested a dedicated settings section with left navigation instead of the global modal. The design-taste-frontend skill informed the audit and restrained use of the existing Bee Team typography, colors and controls; no new UI dependency was added.

## Behavior

- Eight independently addressable settings pages: appearance, chat access, voice, archived conversations, language, privacy, connection and data transfer.
- Desktop left navigation; horizontally scrollable section navigation on narrow screens, with the selected item brought into view.
- Browser navigation, direct URLs, active-page semantics and heading focus on section changes.
- The chat workspace stays mounted but hidden while settings are open.
- Archived conversations and read-only history are page content; deletion asks for inline confirmation. Existing lifecycle/idempotency protections are preserved.
- Unsupported, loading and failed archive-capability requests have explicit states.

This supersedes the modal presentation described in the earlier conversation-archive design; its backend contracts and lifecycle semantics remain unchanged.

## Validation

- Full frontend suite: 201 files, 1140 tests passed with four workers. Two timing-sensitive task tests from the initial unrestricted parallel run passed in isolation and in the full rerun.
- Additional final targeted tests cover settings navigation/workspace preservation, archive history and inline deletion cancellation.
- Frontend production build and translation audit passed.
- Browser smoke check: all eight pages, direct reload, return to chat, settings entry, light/dark themes, desktop 1440px and mobile 390px; no horizontal document overflow or settings/history dialogs.
- Rust build and all 394 tests passed. Rust tests use temporary SQLite databases and a dedicated PostgreSQL 18 test container, never the desktop database.

The final desktop check exposed the embedded server's separate deep-link allowlist. Added only the eight settings paths (and the settings root), with regression coverage for valid pages and rejection of unknown settings paths/missing assets. API and MCP exclusions remain unchanged.

All six embedded-frontend integration tests passed with the production UI build.
