import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ApiProvider } from "@/api/context";
import { ApiError, type BeeApi, type Task } from "@/api/types";
import { setLocalePreference } from "@/i18n";
import { TaskCard } from "./boards";
import { NoteDragProvider, NoteDropColumn, taskDropPosition } from "./notes/note-board-drag";
import type { TaskMoveDraft } from "./task-card-move";
const task = { id: "task", boardId: "board", parentId: null, slug: "task", title: "Manual task", version: 4, statusId: "old", archivedAt: null, deletedAt: null, block: { blocked: false }, progress: { percent: 20 }, childSummary: { total: 0, done: 0 }, currentSummary: "Existing worker summary", executorAgentId: "agent" } as Task;
const transfer = () => ({ setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: "", dropEffect: "" });
function fixture() {
  const rows = new Map<string, TaskMoveDraft>();
  const store = { load: async (id: string) => rows.get(id) ?? null, save: async (id: string, value: TaskMoveDraft) => { rows.set(id, value); }, remove: async (id: string) => { rows.delete(id); } };
  return { rows, store };
}
it("moves tasks manually from the title, preserves the full preview and replays uncertain moves after remount", async () => {
  setLocalePreference("en");
  const { rows, store } = fixture();
  const move = vi.fn(async () => { expect(rows.get(task.id)?.pending).toBeTruthy(); return task; }).mockRejectedValueOnce(new ApiError(0, "network_error", "Offline"));
  const api = { moveTaskManually: move, get: vi.fn(async () => ({ name: "Agent" })) } as unknown as BeeApi;
  const show = () => render(<ApiProvider api={api}><NoteDragProvider><TaskCard task={task} manualMove moveStore={store} /><NoteDropColumn boardId="board" statusId="next" label="Next" disabled={false}><div data-board-task-id="sibling" data-parent-id="">Target</div></NoteDropColumn><NoteDropColumn boardId="board" statusId="locked" disabled label="Locked">Locked</NoteDropColumn></NoteDragProvider></ApiProvider>);
  const mounted = show();
  const card = screen.getByRole("article");
  await waitFor(() => expect(card).toHaveAttribute("draggable", "true"));
  const dataTransfer = transfer();
  fireEvent.dragStart(screen.getByRole("link", { name: "Manual task" }), { dataTransfer });
  expect(dataTransfer.setDragImage).toHaveBeenCalled();
  expect((dataTransfer.setDragImage.mock.calls[0][0] as HTMLElement).textContent).toContain("Existing worker summary");
  expect(card).toHaveClass("note-card-origin");
  fireEvent.drop(screen.getByRole("region", { name: "Locked" }), { dataTransfer });
  expect(move).not.toHaveBeenCalled();
  fireEvent.dragOver(screen.getByRole("region", { name: "Next" }), { dataTransfer });
  expect(screen.getByRole("region", { name: "Next" }).querySelector(".note-drop-marker")).not.toHaveAttribute("hidden");
  fireEvent.drop(screen.getByRole("region", { name: "Next" }), { dataTransfer });
  expect(await screen.findByText("Offline")).toBeVisible();
  expect(move).toHaveBeenCalledWith(task.id, { statusId: "next", beforeTaskId: null }, 4, expect.any(String));
  mounted.unmount();
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  await waitFor(() => expect(move).toHaveBeenCalledTimes(2));
  expect(move.mock.calls[0]).toEqual(move.mock.calls[1]);
  await waitFor(() => expect(rows.size).toBe(0));
});
it("does not drag tasks when disabled or archived", () => {
  const { store } = fixture();
  render(<ApiProvider api={{ moveTaskManually: vi.fn(), get: vi.fn() } as unknown as BeeApi}><NoteDragProvider><TaskCard task={task} moveStore={store} /><TaskCard task={{ ...task, id: "archived", archivedAt: "2026-01-01" }} manualMove moveStore={store} /></NoteDragProvider></ApiProvider>);
  for (const card of screen.getAllByRole("article")) expect(card).toHaveAttribute("draggable", "false");
});
it("anchors task ordering only to siblings, excludes notes/source and protects unloaded tails", () => {
  const column = document.createElement("section");
  column.innerHTML = '<article data-note-id="note"></article><article data-board-task-id="source" data-parent-id=""></article><article data-board-task-id="foreign" data-parent-id="parent"></article><article data-board-task-id="sibling" data-parent-id=""></article>';
  Array.from(column.children).forEach((card, i) => vi.spyOn(card, "getBoundingClientRect").mockReturnValue({ top: 100 + i * 100, height: 80, bottom: 180 + i * 100 } as DOMRect));
  expect(taskDropPosition(column, 110, "source", null, true).beforeTaskId).toBe("sibling");
  expect(taskDropPosition(column, 500, "source", null, true).beforeTaskId).toBeNull();
  expect(taskDropPosition(column, 500, "source", null, false).beforeTaskId).toBe("sibling");
  expect(taskDropPosition(column, 500, "source", "unloaded-parent", false).valid).toBe(false);
  expect(taskDropPosition(column, 500, "source", "unloaded-parent", true).valid).toBe(true);
});

it("previews null task anchors at the whole column end even after unrelated siblings", () => {
  const column = document.createElement("section");
  column.innerHTML = '<article data-board-task-id="sibling" data-parent-id=""></article><article data-board-task-id="other-child" data-parent-id="parent"></article>';
  vi.spyOn(column.children[0], "getBoundingClientRect").mockReturnValue({ top: 100, height: 80, bottom: 180 } as DOMRect);
  vi.spyOn(column.children[1], "getBoundingClientRect").mockReturnValue({ top: 200, height: 80, bottom: 280 } as DOMRect);
  expect(taskDropPosition(column, 300, "source", null, true)).toMatchObject({ beforeTaskId: null, top: 280, valid: true });
  expect(taskDropPosition(column, 300, "source", "no-siblings", true)).toMatchObject({ beforeTaskId: null, top: 280, valid: true });
});
