# Changelog

## Unreleased

- Keep shape, arrow and connector tools active after drawing so users can create consecutive objects; Escape returns to selection.

- Draw freehand strokes, shapes, arrows and live connectors alongside cards and texts in Free boards; add images by picker, drop or paste, with shared undo/redo and recoverable local drafts.
- Expose versioned drawing and image operations over HTTP/MCP and include drawing assets in portable format 4 backups while retaining older import formats.

- Write and style text directly on the Free board, with recoverable autosave, text-only undo/redo, grid-aligned movement and resizing, and atomic conversion into a note. Texts are available through HTTP/MCP and included in portable exports.

- Move Grid cards using a dedicated top drag bar in both Auto-organize and Free modes; card bodies remain available for text selection and normal interaction.

- Snap Free canvas card moves and resizing to a visible, zoom-aware grid without moving neighboring cards or compacting empty space.

- Switch between Auto-organize and a zoomable Free canvas. Each board remembers both arrangements, including overlapping cards and the camera position.

- Drag Grid cards from their surface and resize their edges, with visible origin and destination feedback, automatic neighbor placement, touch and keyboard controls, and preserved layouts for each screen width.

- Place the Grid status selector alongside the other compact board filters.

- Remove the automatic analytics consent prompt from the app; optional analytics remain controlled through Settings.

- Switch a board to Grid to arrange tasks and notes together, change individual card sizes, and restore the layout on the same browser or desktop installation.

- Mix tasks and notes freely in board columns with a shared saved order and insertion feedback, including placement before, between or after either card type.

- Drag task cards between columns and reorder sibling tasks with a full card preview and insertion feedback. Record manual human moves without creating execution summaries or changing progress and work summaries; preserve pending requests for safe retries.

- Carry a full note-card preview under the pointer during dragging, including the background and content.

- Avoid flashing empty-column messages while dragging notes and refreshing board data.

- Give note cards the same solid surface, border, spacing and footer styling as task cards.

- Show the original note position and precise insertion marker while dragging; remove the column dropdown from note cards while retaining Status in the editor.

- Fix note dragging in the Windows desktop app by allowing board drag events through WebView2.

- Drag note cards between board columns or before another note; change Status directly in the note editor with pending text saved first.

- Create agents, teams, boards and tasks manually from dedicated pages, with explicit human choices, recoverable drafts and safe retries. Creation does not start execution or send messages.
- Add board note cards with visual Markdown editing, source mode, recoverable autosave, inline conflict resolution, archive and restore. Browse notes and tasks together with server-side pagination and separate counts.
- Preserve local drafts across desktop restarts and changing loopback ports. Portable transfer format 2 includes notes and continues to accept format 1 archives.
- Make the sessions context menu smaller and more subtle, with compact spacing and icons.

- Give global settings a dedicated workspace with left navigation and separate, linkable pages. Browse archived conversations and read their history without modals, with inline removal confirmation and responsive navigation.

- Archive conversations and manage archived conversations from app settings, including read-only history, restoration and removal from Bee Team. Protect pending work and voice calls, and preserve provider sessions, files and task history.

- Move Hive navigation into the desktop content header, with compact icons in narrow panels; keep mobile navigation above the content.

- Add an experimental macOS desktop app (Tauri) that runs the Bee Team server in its own process and opens the embedded UI in a native window, with optional settings in `~/.beeteam/desktop.env`. Quitting closes open event streams immediately instead of waiting on idle connections. A development mode (`node scripts/dev-desktop.mjs`) opens the window on the Vite dev server with hot reload and restarts the app when desktop code changes.

- Match session filter control and search icon sizes to the board header on desktop and mobile.

- Open directly to chat instead of a separate onboarding home page, while keeping Hive navigation and existing conversations available.

- Show Hive content on narrow screens instead of leaving it behind the docked chat; Home or closing the content returns to the chat.

- Allow managed chats to start when an unselected Codex plugin's MCP server is unavailable, without enabling other integrations.

- Keep new managed Codex sessions resumable before their first message without submitting a synthetic model turn.

- Use internal, current-contract guidance when creating teams, agents, boards and tasks in managed chats, without creation-skill setup or announcements. Apply the same routing to resumed chats while preserving custom agent profiles and existing coordination workflows.

- Replace the floating voice card with a transparent, freely draggable avatar and four icon controls. Use neutral theme colors for all voice states, preserve position when returning to the chat, and keep errors separately readable and dismissible.

- Keep voice calls active in their original conversation while browsing or typing elsewhere, including Home. Show floating call controls with the original conversation, independent mutes, return and end actions; explicitly starting voice elsewhere replaces the previous call.

- Float the chat when its docked resize border is dragged beyond the minimum width, preserving conversation, draft and voice.

- Remove the introductory tour suggestion from the chat welcome screen.

- Use Source Sans 3 for interface text and headings, and neutral border-only hover for chat suggestions.

- Replace the legacy yellow sparkle mark in agent status and configuration states with the standard Bee Team logo.

- Suggest the relevant team leader from board, team and task pages, with explicit new-chat or latest-valid-conversation actions.

- Keep the sessions toggle only in the chat header and use a simple window outline for restoring floating chat.

- Keep chat suggestion buttons stationary on hover.

- Add a subtle, theme-aware Bee Team logo watermark above the chat welcome heading.

- Make Home open a fresh chat without eagerly creating a session; send starter suggestions directly and keep late replies from reopening a previous chat.

- Use subtle theme-neutral highlights for panel dragging and resizing.

- Compact chat-access menu typography and prevent its selection indicator from squeezing descriptions.

- Remove the decorative hexagon above the chat welcome heading.

- Keep listing-card footers visible by fitting description previews into the remaining card height.

- Remove the redundant chat toggle from the navigation sidebar; retain floating and restoring in the chat header.

- Show floating-chat session information in an external anchored panel without expanding compact chat or shifting its contents.

- Toggle compact floating chat with a header double-click, preserving live voice and drafts, and constrain floating movement and resizing to the content area outside navigation sidebars.

- Resize floating chat from its borders and corners without visible grips while preserving the conversation, with keyboard controls and independently saved floating dimensions.

- Gently attract and smoothly settle the floating chat at six positions: corners and the top/bottom centers, respecting reduced motion and using a smaller, subtler floating-window shadow.

- Keep the chat alive as a draggable floating window when retracted, with saved screen position and a control to dock it again.

- Move team and leader metadata into a responsive, read-only session information sidebar opened from the chat's three-dot button.

- Remove the request selector and duplicate new-conversation button from the team chat header; new conversations remain available in Sessions.

- Add independent microphone and assistant playback mute buttons beside the live voice avatar.

- Extend the chat history scrollbar across the full panel height at the right edge while keeping heading and composer fixed.

- Choose the voice for future calls in general settings, using the installed Codex voice list and a device-local preference.

- Scroll to the end of the chat once when voice is activated, then preserve manual scrolling.

- Keep the chat viewport fixed during voice calls, with messages scrolling beneath the floating avatar and extra internal bottom padding.

- Save user and assistant voice transcripts in the main conversation timeline, with history restored after calls and page reloads. Voice origin remains recorded without a visible message label.

- Place the transparent amber voice avatar above the composer and combine microphone, text send and end-call actions in its existing button. Keep audio-reactive bars and reduced-motion support.

- Add live voice conversations to managed chats, with clear execution requests delegated to Codex while the voice session continues.

- Show Codex reasoning summaries in team chats while the agent works; they collapse when the reply finishes and stay available in history. Raw model reasoning is never stored or displayed.
- Give Bee Team-owned Codex chats built-in, non-removable coordination guidance for leaders and workers, while preserving local developer instructions.
- Remove the web search and MCP permissions note from the chat access menu.
- Open new team chats without manually configuring the leader; the first message starts an owned session with default settings.
- Configure team chat MCP servers and additional skill folders through a local Bee Team TOML file instead of chat setup fields.
- Choose a per-chat Codex access mode below the team chat composer and set the default in global settings on this device. Full access requires confirmation; the Codex configuration option uses the local configuration.
- Place the main navigation buttons below the logo, keep preferences at the bottom, and allow the rail to scroll on short screens.
- Overlay the chat table copy button in the upper-right corner and make generated file cards fill the available width.
- Remove the keyboard shortcut hint from the managed chat composer.
- Order the navigation controls as Home, Chat, Sessions, and Hive. Hive groups Boards, Agents, and Teams in its own sidebar inside the content panel, turns into tabs on narrow screens, and reopens the last Hive section visited.
- Make the fixed navigation rail and its icon buttons 25% smaller.

- Clear the active destination highlight while the content panel is hidden.

- Move the panel layouts button to the navigation's bottom preferences.
- Close and reopen the content panel from its active destination button while keeping the current page and drafts.

- Copy chat tables as CSV using an accessible button shown on hover or focus.

- Remove vertical lines from Markdown tables in managed chat, keeping horizontal row separators.

- Remove the assistant logo beside chat messages, giving their content the full available width.

- Show managed-agent output files as compact chat cards with download and sandboxed PDF preview. Store explicitly cited files from the agent's `output/` directory with the conversation, and allow recovery of older citations on their original installation without exposing local paths.

- Highlight fenced Markdown code blocks with language-specific colors that follow the light or dark theme and use the standard card background; unsupported languages remain readable as plain code.

- Show images generated by managed agents in the chat. Bee Team stores a copy of each PNG, JPEG or WebP image with the conversation, so it survives Codex cleanup and transfers; open an image at full size in a new tab. HTTP `GET /api/v2/agent-conversations/{conversationId}/messages/{messageId}/images/{imageId}` returns the bytes, and message listings in HTTP and MCP include the image metadata. Leader chat still records image generation only as a tool step.

- Show the current conversation title in team chat and navigate conversations from Sessions, with a shortcut in the chat header. Remove board and team selectors from managed chat; existing board associations and worker and legacy history remain available.

- Highlight the active session with a subtle background instead of a side border.

- Remove drag-grip icons from panel headers while retaining drag and keyboard controls.

- Rearrange the sessions, content and chat panels by dragging their headers or choosing one of six keyboard-accessible layouts with compact icon-only previews from the navigation. A blue preview shows the drag position, including the middle; the order is saved and drafts stay intact. Resize adjacent panels using their dividers or arrow keys while the navigation stays fixed; panel widths are saved and the chat remains limited to 80% of the viewport.

- Remove pointer-focus highlights from text fields, searches, and chat composers while retaining visible keyboard focus.

- Add a collapsible **Sessions** sidebar next to the main navigation that lists team-leader chats with title search, searchable filters by team, board and agent, update-time sorting, and up to three nested grouping levels in any order (for example Team > Board > Agent). Sessions load as you scroll; filter, sort, grouping and visibility choices are saved on this device, and narrow screens open a drawer. HTTP and MCP can associate a board with a session; historical boards remain visible after transfer, and previous leaders' sessions open read-only. Switching sessions preserves an uncertain send's original message and key for an explicit retry, while rejected drafts and errors are restored when reopening chat.

- Expand the chat panel to 80% of the viewport, keep wide conversations centered, move the chat toggle to the main navigation, and keep narrow content, detail views, and filters usable beside it. Apply a half-rem gutter to the content and its header, including the breadcrumb. Preserve the default HQ draft when the panel is closed and reopened.

- Drag the chat panel by its header to dock it on the left or right with a blue snap preview, choose its position with the layout menu, and resize it with a visible edge handle while it splits the screen with the content.

- Use a plain-text, multiline chat editor that preserves Markdown and existing keyboard shortcuts while removing rich formatting from pasted content.

- Address each team's chat to its leader, manage worker execution and read-only history from agent details, and review pending worker approvals in the team panel even without an active leader conversation. Approvals follow current team membership; direct worker requests through HTTP/MCP remain available.

- Redesign the agent chat as an AI-assistant thread: user messages in bubbles, agent replies with a hexagonal mark that pulses while work runs, inline status and approval cards, an auto-growing composer that sends with Enter, compact conversation/settings controls, and Bee Team HQ starter prompts for creating teams, agents and boards.

- Seed a protected **Bee Team HQ** team on every database, led by the **Bee Team Guide** agent and with a **Getting started** board, so a fresh installation opens a ready chat for creating teams, agents and boards. HQ resources are marked as system resources, cannot be archived or reassigned through HTTP/MCP, and an untouched seed does not block portable restore.

- Keep the chat entry point visible without a selected team and restore the selected team and panel visibility after reload.

- Fix integrated agent workspaces to `~/.beeteam/workspaces/<agent-id>`, recreate missing directories before execution, and remove folder selection from HTTP/MCP and chat. Preserve historical conversations and files in previously selected folders.

- Implement managed-agent requests and conversations through HTTP/MCP, durable per-agent queues, owned Codex execution, approvals/recovery, and the existing chat side panel. Preserve legacy history and reject binding changes after explicit managed configuration.

- Define proposed Bee Team-managed agent contracts, strict request DTOs, HTTP/MCP parity fixtures and generated frontend types. The runtime is available on the review branch; global legacy session-binding retirement remains pending.

- Restore internal scrolling on long detail pages inside the persistent chat workspace.

- Move integrated leader chat to a persistent, resizable side panel with a saved left/right position in Appearance settings.

- Generate new record metadata timestamps at microsecond precision so PostgreSQL write responses and subsequent reads agree, without rewriting existing data or replay snapshots.

- Add a team leader chat backed by Bee Team-owned Codex App Server sessions, with persistent history, streamed responses, cancellation and per-action approvals.
- Keep external MCP/skills sessions separate from integrated sessions in mixed teams. Create integrated worker sessions through the same HTTP and MCP lifecycle service.
- Configure integrated web search, command network access, native skills and selected local MCP servers without granting full filesystem access.
- Recover confirmed outcomes of uncertain chat turns by querying their original provider turn, without resending work. Unknown creation outcomes remain explicit and are never guessed.

- Clarify external and integrated session workflows in role/setup skills, including mixed teams, pending external messages and avoiding duplicate direct notifications.

- Keep truncated execution summary titles within their length limit.

- Deliver Conversation mentions to explicitly linked Codex sessions, track acknowledgements and uncertain outcomes, and notify the team leader once for each worker execution summary.
- Select team agents by name with @ mentions and inspect delivery state in the task Conversation.

- Match the default browser icon to the bold Bee Team outline.

## 0.1.4

- Long subtask lists scroll inside the task overview.

- The Plans and Timeline lists fit the visible panel as you scroll or resize. Event details use square corners and no outer border.

- Identify agents, teams, boards, and task metadata by their icons in the task detail sidebar.

- Copy the update request when the panel and API versions differ. The sidebar update indicator uses a more compact disc within the standard navigation button.

## 0.1.3

- Switching appearance reveals the new theme outward from the control you used.
- Available updates appear beside Home. Open the indicator to compare installed and available versions and copy an update request.
- Copy buttons keep their label and confirm success by changing the icon. Home includes shortcuts to documentation, teams, agents and boards.
- Links from the app carry the selected appearance into the website and documentation.
- Workers now route questions to their leader through task comments. The role skills and MCP describe how to write a short update on the task's current state.

## 0.1.2

- New work summaries accept up to 200 characters. Previously saved summaries are preserved.
- The hosted app offers a direct link to the local panel when it cannot connect.
- Cookie preferences are available in app settings, and chart points have a thinner hover outline.
