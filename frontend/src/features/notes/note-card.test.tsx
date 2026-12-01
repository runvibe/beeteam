import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ApiProvider } from "@/api/context";
import type { NoteSummary } from "@/api/notes";
import { ApiError, type BeeApi } from "@/api/types";
import { setLocalePreference } from "@/i18n";
import { summarizeDraft } from "@/state/local-drafts";
import { NoteDragProvider, NoteDropColumn } from "./note-board-drag";
import { NoteCard } from "./note-card";
import type { NoteDraft } from "./note-save-controller";

const note: NoteSummary = {
  id: "note",
  boardId: "board",
  statusId: "original",
  title: "Example",
  excerpt: "Body",
  contentFormat: "markdown",
  position: "A",
  createdBy: { actorKind: "human", actorId: null },
  version: 5,
  createdAt: "",
  updatedAt: "",
  archivedAt: null,
  deletedAt: null,
};

it("replays the same persisted move after a remount and clears it after the acknowledgement", async () => {
  setLocalePreference("en");
  const drafts = new Map<string, NoteDraft>();
  const store = {
    load: async (id: string) => drafts.get(id) ?? null,
    save: async (id: string, value: NoteDraft) => {
      drafts.set(id, value);
    },
    remove: async (id: string) => {
      drafts.delete(id);
    },
    list: async () => [...drafts].map(([id, value]) => summarizeDraft(id, value)),
  };
  const move = vi
    .fn(async () => {
      if (drafts.get(note.id)?.pending?.operation !== "move")
        throw Error("Move was not durable");
      return { ...note, version: 6 };
    })
    .mockRejectedValueOnce(new ApiError(0, "network_error", "Offline"));
  const api = { notes: { move } } as unknown as BeeApi;
  const renderCard = () =>
    render(
      <ApiProvider api={api}>
        <NoteCard
          note={note}
          columns={[{ id: "next", name: "Next" }]}
          draftStore={store}
        />
      </ApiProvider>,
    );
  const first = renderCard();
  const column = screen.getByRole("combobox", { name: "Move to column" });
  await waitFor(() => expect(column).toBeEnabled());
  fireEvent.change(column, { target: { value: "next" } });
  expect(await screen.findByText("Offline")).toBeVisible();
  first.unmount();
  renderCard();
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  await waitFor(() => expect(move).toHaveBeenCalledTimes(2));
  expect(move.mock.calls[0]).toEqual(move.mock.calls[1]);
  await waitFor(() => expect(drafts.has(note.id)).toBe(false));
});

it("moves a dragged note through a durable request and ignores read-only destinations", async () => {
  const rows = new Map<string, NoteDraft>();
  const store = { load: async (id: string) => rows.get(id) ?? null,
    save: async (id: string, value: NoteDraft) => { rows.set(id, value); },
    remove: async (id: string) => { rows.delete(id); } };
  const move = vi.fn(async () => {
    expect(rows.get(note.id)?.pending?.operation).toBe("move");
    return { ...note, statusId: "next", version: 6 };
  });
  render(<ApiProvider api={{ notes: { move } } as unknown as BeeApi}><NoteDragProvider>
    <NoteCard note={note} draftStore={store} />
    <NoteDropColumn boardId="board" statusId="locked" disabled><span>Locked destination</span></NoteDropColumn>
    <NoteDropColumn boardId="other-board" statusId="other" disabled={false}><span>Foreign destination</span></NoteDropColumn>
    <NoteDropColumn boardId="board" statusId="next" disabled={false}><span data-note-id="target-note">Next destination</span></NoteDropColumn>
  </NoteDragProvider></ApiProvider>);
  expect(screen.getByText("Next destination").parentElement).toHaveClass("kanban-column");
  expect(screen.getByText("Next destination").parentElement?.tagName).toBe("SECTION");
  const card = screen.getByRole("article");
  await waitFor(() => expect(card).toHaveAttribute("draggable", "true"));
  const dataTransfer = { setData: vi.fn(), effectAllowed: "", dropEffect: "" };
  fireEvent.dragStart(card, { dataTransfer });
  fireEvent.drop(screen.getByText("Locked destination"), { dataTransfer });
  fireEvent.drop(screen.getByText("Foreign destination"), { dataTransfer });
  expect(move).not.toHaveBeenCalled();
  fireEvent.dragOver(screen.getByText("Next destination"), { dataTransfer });
  fireEvent.drop(screen.getByText("Next destination"), { dataTransfer });
  await waitFor(() => expect(move).toHaveBeenCalledWith(note.id, { statusId: "next", beforeNoteId: "target-note" }, note.version, expect.any(String)));
});
