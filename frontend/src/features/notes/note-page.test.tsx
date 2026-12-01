import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiProvider } from "@/api/context";
import type { Note, NotesApi } from "@/api/notes";
import type { BeeApi } from "@/api/types";
import { setLocalePreference } from "@/i18n";
import { NotePage } from "./note-page";
import type { NoteDraft } from "./note-save-controller";
import { summarizeDraft } from "@/state/local-drafts";

const note: Note = {
  id: "01940000-0000-7000-8000-000000000011",
  boardId: "01940000-0000-7000-8000-000000000012",
  statusId: "01940000-0000-7000-8000-000000000013",
  content: "# Initial",
  title: "An example",
  contentFormat: "markdown",
  position: "a",
  createdBy: { actorKind: "human", actorId: null },
  version: 1,
  createdAt: "",
  updatedAt: "",
  archivedAt: null,
  deletedAt: null,
};
const draftId = "01940000-0000-7000-8000-000000000019";
const column = {
  id: note.statusId,
  name: "First",
  boardId: note.boardId,
  archivedAt: null,
};
function fixture(current?: Note) {
  const rows = new Map<string, NoteDraft>();
  const draftStore = {
    load: async (id: string) => rows.get(id) ?? null,
    save: async (id: string, value: NoteDraft) => {
      rows.set(id, value);
    },
    remove: async (id: string) => {
      rows.delete(id);
    },
    list: async () => [...rows].map(([id, value]) => summarizeDraft(id, value)),
  };
  const notes = {
    get: vi.fn(async () => current ?? note),
    create: vi.fn(async (_boardId, input) => ({ ...note, ...input })),
    update: vi.fn(async (_id, input) => ({ ...note, ...input, version: 2 })),
    archive: vi.fn(async (_id, input) => ({
      ...(current ?? note),
      archivedAt: input.archived ? "archived" : null,
      version: 2,
    })),
    delete: vi.fn(async () => ({ ...note, deletedAt: "deleted", version: 2 })),
  } as unknown as NotesApi;
  const api = {
    notes,
    get: vi.fn(async () => ({
      id: note.boardId,
      archivedAt: null,
      name: "Board",
      slug: "board",
    })),
    list: vi.fn(async () => ({ items: [column] })),
  } as unknown as BeeApi;
  return { api, notes, draftStore };
}
afterEach(() => history.replaceState(null, "", "/"));

describe("note page", () => {
  it("creates an independent note after explicit save and replaces the draft route", async () => {
    setLocalePreference("en");
    const f = fixture();
    history.replaceState(
      null,
      "",
      `/app/boards/${note.boardId}/notes/new?draftId=${draftId}`,
    );
    render(
      <ApiProvider api={f.api}>
        <NotePage
          boardId={note.boardId}
          draftId={draftId}
          draftStore={f.draftStore}
        />
      </ApiProvider>,
    );
    const title = await screen.findByRole("textbox", { name: "Note title" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(f.notes.create).not.toHaveBeenCalled();
    fireEvent.change(title, { target: { value: "New independent note" } });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    await waitFor(() =>
      expect(location.pathname).toBe(`/app/notes/${note.id}`),
    );
    expect(f.notes.create).toHaveBeenCalledWith(
      note.boardId,
      { title: "New independent note", content: "", statusId: note.statusId },
      expect.any(String),
    );
    expect(screen.getByText("Saved")).toBeVisible();
  });

  it("keeps one writer for the same draft and opens its receipt on takeover", async () => {
    setLocalePreference("en");
    const f = fixture();
    const secondApi = { ...f.api, notes: { ...f.notes } };
    history.replaceState(
      null,
      "",
      `/app/boards/${note.boardId}/notes/new?draftId=${draftId}`,
    );
    const first = render(
      <ApiProvider api={f.api}>
        <NotePage
          boardId={note.boardId}
          draftId={draftId}
          draftStore={f.draftStore}
        />
      </ApiProvider>,
    );
    const firstUi = within(first.container);
    const title = await firstUi.findByRole("textbox", { name: "Note title" });
    fireEvent.change(title, { target: { value: "Owner's unsaved edit" } });
    const second = render(
      <ApiProvider api={secondApi}>
        <NotePage
          boardId={note.boardId}
          draftId={draftId}
          draftStore={f.draftStore}
        />
      </ApiProvider>,
    );
    const secondUi = within(second.container);
    expect(
      await secondUi.findByText(/open for editing in another tab/),
    ).toBeVisible();
    expect(secondUi.queryByRole("textbox", { name: "Note title" })).toBeNull();
    expect(f.notes.create).not.toHaveBeenCalled();
    fireEvent.click(firstUi.getByRole("button", { name: /^Save$/ }));
    await waitFor(() =>
      expect(location.pathname).toBe(`/app/notes/${note.id}`),
    );
    await waitFor(async () =>
      expect((await f.draftStore.load(draftId))?.creationReceipt).toBe(true),
    );
    first.unmount();
    expect(
      await secondUi.findByRole("textbox", { name: "Note title" }),
    ).toBeVisible();
    expect(f.notes.create).toHaveBeenCalledTimes(1);
    expect(f.notes.get).toHaveBeenCalledWith(note.id, expect.anything());
  });
  it("lets the user discard and leave after storage blocks an unsubmitted save", async () => {
    setLocalePreference("en");
    const f = fixture();
    f.draftStore.save = async () => {
      throw Error("storage denied");
    };
    f.draftStore.remove = async () => {
      throw Error("storage denied");
    };
    history.replaceState(null, "", `/app/notes/${note.id}?draftId=${draftId}`);
    render(
      <ApiProvider api={f.api}>
        <NotePage
          noteId={note.id}
          draftId={draftId}
          draftStore={f.draftStore}
        />
      </ApiProvider>,
    );
    const title = await screen.findByRole("textbox", { name: "Note title" });
    fireEvent.change(title, { target: { value: "Unsent title" } });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    await screen.findByText("Save failed", { exact: true });
    expect(f.notes.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Back to board" }));
    const discard = await screen.findByRole("button", {
      name: "Discard unsent edits",
    });
    expect(discard).toBeEnabled();
    fireEvent.click(discard);
    await waitFor(() =>
      expect(location.pathname).toBe(`/app/boards/${note.boardId}`),
    );
  });
  it("keeps the editor open when a stored draft could not be removed", async () => {
    setLocalePreference("en");
    const f = fixture();
    history.replaceState(null, "", `/app/notes/${note.id}?draftId=${draftId}`);
    render(
      <ApiProvider api={f.api}>
        <NotePage
          noteId={note.id}
          draftId={draftId}
          draftStore={f.draftStore}
        />
      </ApiProvider>,
    );
    const title = await screen.findByRole("textbox", { name: "Note title" });
    fireEvent.change(title, { target: { value: "Stored draft" } });
    await waitFor(async () =>
      expect((await f.draftStore.load(draftId))?.buffer.title).toBe(
        "Stored draft",
      ),
    );
    f.draftStore.save = async () => {
      throw Error("storage denied");
    };
    f.draftStore.remove = async () => {
      throw Error("storage denied");
    };
    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    await screen.findByText("Save failed", { exact: true });
    expect(f.notes.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Back to board" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Discard unsent edits" }),
    );
    await screen.findByText(/Could not remove the stored draft/);
    expect(location.pathname).toBe(`/app/notes/${note.id}`);
    expect(title).toHaveValue("Stored draft");
    fireEvent.click(
      screen.getByRole("button", { name: "Keep draft and leave" }),
    );
    await waitFor(() =>
      expect(location.pathname).toBe(`/app/boards/${note.boardId}`),
    );
  });
  it("opens archived notes read-only and restores them inline", async () => {
    setLocalePreference("en");
    const f = fixture({ ...note, archivedAt: "archived" });
    history.replaceState(null, "", `/app/notes/${note.id}`);
    render(
      <ApiProvider api={f.api}>
        <NotePage noteId={note.id} draftStore={f.draftStore} />
      </ApiProvider>,
    );
    expect(await screen.findByText("This note is archived.")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Note title" })).toHaveAttribute(
      "readonly",
    );
    expect(screen.queryByRole("button", { name: /^Save$/ })).toBeNull();
    const visual = await screen.findByRole("textbox", {
      name: "Visual editor",
    });
    expect(visual).not.toHaveAttribute("contenteditable", "true");
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() =>
      expect(f.notes.archive).toHaveBeenCalledWith(
        note.id,
        { archived: false },
        1,
        expect.any(String),
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("textbox", { name: "Note title" }),
      ).not.toHaveAttribute("readonly"),
    );
  });
});

it("saves edited text before changing status inside the note editor", async () => {
  setLocalePreference("en");
  const f = fixture(note);
  const next = { ...column, id: "01940000-0000-7000-8000-000000000014", name: "Next" };
  vi.mocked(f.api.list).mockResolvedValue({ items: [column, next] } as never);
  f.notes.move = vi.fn(async (_id, input) => ({ ...note, title: "Edited before move", statusId: input.statusId, version: 3 }));
  render(<ApiProvider api={f.api}><NotePage noteId={note.id} draftId={draftId} draftStore={f.draftStore} /></ApiProvider>);
  const status = await screen.findByRole("combobox", { name: "Status" });
  fireEvent.change(screen.getByRole("textbox", { name: "Note title" }), { target: { value: "Edited before move" } });
  fireEvent.change(status, { target: { value: next.id } });
  await waitFor(() => expect(f.notes.move).toHaveBeenCalledWith(note.id, { statusId: next.id }, 2, expect.any(String)));
  await waitFor(() => expect(status).toHaveValue(next.id));
});
