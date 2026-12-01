import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ApiProvider } from "@/api/context";
import { ApiError, type BeeApi, type Task } from "@/api/types";
import type { NoteSummary } from "@/api/notes";
import { setLocalePreference } from "@/i18n";
import { TaskCard } from "./boards";
import { NoteCard } from "./notes/note-card";
import { BoardInsertionPlaceholder, NoteDragProvider, NoteDropColumn } from "./notes/note-board-drag";
import type { NoteDraft } from "./notes/note-save-controller";
import type { TaskMoveDraft } from "./task-card-move";
import { localDraftStore } from "@/state/local-drafts";
import { MixedBoard } from "./mixed-board";

const task = { id: "moving-task", boardId: "board", parentId: "different-parent", slug: "task", title: "Moving task", version: 4, statusId: "old", archivedAt: null, deletedAt: null, block: { blocked: false }, progress: { percent: 20 }, childSummary: { total: 0, done: 0 }, currentSummary: "Existing worker summary", executorAgentId: "agent" } as Task;
const note = { id: "moving-note", boardId: "board", title: "Moving note", statusId: "old", version: 3, contentFormat: "markdown", position: "A", excerpt: "Note content", createdBy: { actorKind: "human", actorId: null }, createdAt: "", updatedAt: "", archivedAt: null, deletedAt: null } as NoteSummary;
function memory<T>() { const rows = new Map<string, T>(); return { rows, store: { load: async (id: string) => rows.get(id) ?? null, save: async (id: string, value: T) => { rows.set(id, value); }, remove: async (id: string) => { rows.delete(id); } } }; }
function dragEvent(element: Element, name: string, transfer: object, y: number) { const event = new MouseEvent(name, { bubbles: true, clientY: y }); Object.defineProperty(event, "dataTransfer", { value: transfer }); fireEvent(element, event); }

it.each(["task", "note"] as const)("moves a %s across kinds with an exact durable anchor and a full-height insertion space", async kind => {
  setLocalePreference("en");
  const notes = memory<NoteDraft>();
  const tasks = memory<TaskMoveDraft>();
  const move = vi.fn(async () => kind === "task" ? task : note).mockRejectedValueOnce(new ApiError(0, "network_error", "Offline"));
  const api = { moveTaskManually: move, notes: { move }, get: vi.fn(async () => ({ name: "Agent" })) } as unknown as BeeApi;
  const show = () => render(<ApiProvider api={api}><NoteDragProvider>
    {kind === "task" ? <TaskCard task={task} manualMove moveStore={tasks.store} /> : <NoteCard note={note} mixedOrder draftStore={notes.store} />}
    <NoteDropColumn boardId="board" statusId="next" label="Destination" disabled={false} mixedOrder>
      <div className="kanban-column-scroll">
        <BoardInsertionPlaceholder statusId="next" beforeCardId="target-note" />
        <article data-note-id="target-note">Target note</article>
        <BoardInsertionPlaceholder statusId="next" beforeCardId="target-task" />
        <article data-board-task-id="target-task" data-parent-id="unrelated-parent">Target task</article>
        <BoardInsertionPlaceholder statusId="next" beforeCardId={null} />
      </div>
    </NoteDropColumn>
  </NoteDragProvider></ApiProvider>);
  const mounted = show();
  const id = kind === "task" ? task.id : note.id;
  const source = mounted.container.querySelector<HTMLElement>(`[data-task-id="${id}"]`)!;
  await waitFor(() => expect(source).toHaveAttribute("draggable", "true"));
  vi.spyOn(source, "getBoundingClientRect").mockReturnValue({ top: 0, bottom: 160, height: 160, width: 250, left: 0 } as DOMRect);
  vi.spyOn(screen.getByText("Target note"), "getBoundingClientRect").mockReturnValue({ top: 100, bottom: 180, height: 80 } as DOMRect);
  vi.spyOn(screen.getByText("Target task"), "getBoundingClientRect").mockReturnValue({ top: 200, bottom: 280, height: 80 } as DOMRect);
  const transfer = { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: "", dropEffect: "" };
  const y = kind === "task" ? 110 : 210;
  const beforeCardId = kind === "task" ? "target-note" : "target-task";
  const surface = mounted.container.querySelector("[data-board-drop-surface]")!;
  expect(surface).toHaveAttribute("hidden");
  fireEvent.dragStart(source.querySelector("a")!, { dataTransfer: transfer });
  expect(surface).not.toHaveAttribute("hidden");
  const destination = screen.getByRole("region", { name: "Destination" });
  dragEvent(destination, "dragover", transfer, y);
  const space = destination.querySelector<HTMLElement>("[data-board-insertion-placeholder]")!;
  expect(space).toHaveAttribute("data-before-card-id", beforeCardId);
  expect(space.style.height).toBe("160px");
  expect(space.nextElementSibling).toHaveAttribute(kind === "task" ? "data-note-id" : "data-board-task-id", beforeCardId);
  expect(source).toHaveClass("note-card-origin");
  expect(destination.querySelector("[data-board-drop-surface]")).toBe(surface);
  dragEvent(destination, "drop", transfer, y);
  expect(await screen.findByText("Offline")).toBeVisible();
  expect(move).toHaveBeenCalledWith(id, { statusId: "next", beforeCardId }, kind === "task" ? 4 : 3, expect.any(String));
  expect(destination.querySelector("[data-board-insertion-placeholder]")).toBeNull();
  expect(surface).toHaveAttribute("hidden");
  mounted.unmount();
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  await waitFor(() => expect(move).toHaveBeenCalledTimes(2));
  expect(move.mock.calls[1]).toEqual(move.mock.calls[0]);
  await waitFor(() => expect(kind === "task" ? tasks.rows.size : notes.rows.size).toBe(0));
});

it("removes the stable drop surface when dragging is cancelled", async () => {
  const tasks = memory<TaskMoveDraft>();
  const move = vi.fn();
  const mounted = render(<ApiProvider api={{ moveTaskManually: move, get: vi.fn() } as unknown as BeeApi}><NoteDragProvider>
    <TaskCard task={task} manualMove moveStore={tasks.store} />
    <NoteDropColumn boardId="board" statusId="next" disabled={false} mixedOrder><span>Target</span></NoteDropColumn>
  </NoteDragProvider></ApiProvider>);
  const source = screen.getByRole("article");
  await waitFor(() => expect(source).toHaveAttribute("draggable", "true"));
  const surface = mounted.container.querySelector("[data-board-drop-surface]")!;
  fireEvent.dragStart(source, { dataTransfer: { setData: vi.fn(), setDragImage: vi.fn() } });
  expect(surface).not.toHaveAttribute("hidden");
  fireEvent.dragEnd(source);
  expect(surface).toHaveAttribute("hidden");
  expect(move).not.toHaveBeenCalled();
});

it("moves note keyboard controls through neighboring task anchors", async () => {
  setLocalePreference("en");
  const notes = memory<NoteDraft>();
  const move = vi.fn(async () => note);
  render(<ApiProvider api={{ notes: { move } } as unknown as BeeApi}><NoteCard note={note} mixedOrder previousNoteId="neighbor-task" draftStore={notes.store} /></ApiProvider>);
  const up = screen.getByRole("button", { name: "Move note up" });
  await waitFor(() => expect(up).toBeEnabled());
  fireEvent.click(up);
  await waitFor(() => expect(move).toHaveBeenCalledWith(note.id, { statusId: "old", beforeCardId: "neighbor-task" }, 3, expect.any(String)));
});

it("opening and moving a placeholder does not restore the scroll anchor of a scrolled mixed column", async () => {
  setLocalePreference("en");
  const load = vi.spyOn(localDraftStore, "load").mockResolvedValue(null);
  const page = { items: [{ kind: "note", note }, { kind: "task", task }], total: 2, noteTotal: 1, taskTotal: 1, hasMore: false, nextOffset: null, limit: 20, offset: 0 };
  const api = { info: async () => ({ apiVersion: "1.0.0", supportedContractVersions: ["v1"], capabilities: ["boards.mixed-order", "tasks.manual-move"] }),
    list: async () => ({ items: [{ id: "old", name: "Backlog" }] }), get: async () => ({ name: "Agent" }),
    moveTaskManually: vi.fn(), notes: { listBoardCards: async () => page, move: vi.fn() } } as unknown as BeeApi;
  const mounted = render(<ApiProvider api={api}><MixedBoard boardId="board" kind="all" filters={{}} /></ApiProvider>);
  const link = await screen.findByRole("link", { name: "Moving task" });
  await waitFor(() => expect(link).toHaveAttribute("draggable", "true"));
  const column = mounted.container.querySelector<HTMLElement>(".kanban-column")!;
  const viewport = column.querySelector<HTMLElement>(".kanban-column-scroll")!;
  const source = column.querySelector<HTMLElement>(`[data-task-id="${task.id}"]`)!;
  const anchor = column.querySelector<HTMLElement>(`[data-task-id="${note.id}"]`)!;
  vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({ top: 100, bottom: 500, height: 400 } as DOMRect);
  vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue({ top: 30, bottom: 150, height: 120 } as DOMRect);
  vi.spyOn(source, "getBoundingClientRect").mockReturnValue({ top: 160, bottom: 300, height: 140 } as DOMRect);
  let scrollTop = 70;
  const setScroll = vi.fn((value: number) => { scrollTop = value; });
  Object.defineProperty(viewport, "scrollTop", { configurable: true, get: () => scrollTop, set: setScroll });
  fireEvent.scroll(viewport);
  const transfer = { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: "", dropEffect: "" };
  fireEvent.dragStart(link, { dataTransfer: transfer });
  dragEvent(column, "dragover", transfer, 50);
  expect(column.querySelector("[data-board-insertion-placeholder]")).toHaveAttribute("data-before-card-id", note.id);
  dragEvent(column, "dragover", transfer, 500);
  expect(column.querySelector("[data-board-insertion-placeholder]")).toHaveAttribute("data-before-card-id", "");
  expect(setScroll).not.toHaveBeenCalled();
  expect(viewport.scrollTop).toBe(70);
  mounted.unmount();
  load.mockRestore();
});
