import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createLocalDraftStore, summarizeDraft } from "./local-drafts";

describe("persistent local drafts", () => {
  it("recovers a pending immutable request across store recreation and isolates API/kind", async () => {
    const indexedDB = new IDBFactory();
    const first = createLocalDraftStore({ indexedDB, scope: "api-one" });
    const value = {
      boardId: "board",
      buffer: { title: "Draft note", content: "# Note", statusId: "open" },
      pending: { key: "same-key", payload: { content: "old" } },
    };
    await first.save("note", "draft", value);
    const restarted = createLocalDraftStore({ indexedDB, scope: "api-one" });
    expect(await restarted.load("note", "draft")).toEqual(value);
    expect(await restarted.load("task", "draft")).toBeNull();
    expect(
      await createLocalDraftStore({ indexedDB, scope: "api-two" }).load(
        "note",
        "draft",
      ),
    ).toBeNull();
    expect(await restarted.list("note")).toEqual([
      {
        id: "draft",
        workflow: "note",
        title: "Draft note",
        boardId: "board",
        dirty: true,
        pending: true,
        completed: false,
        operationOnly: false,
        corrupt: false,
      },
    ]);
    await restarted.remove("note", "draft");
    expect(await restarted.load("note", "draft")).toBeNull();
  });
  it("bounds listing metadata and keeps request details out of manual draft summaries", () => {
    const title = "🐝".repeat(257);
    const summary = summarizeDraft("draft", {
      format: "manual-creation",
      value: {
        fields: {
          kind: "task",
          title,
          specification: "private",
          boardId: "board",
        },
        origin: "/boards/board",
        phase: "completed",
        dirty: false,
        envelope: { body: { specification: "private" } },
        receipt: { id: "task" },
      },
    });
    expect(summary).toEqual({
      id: "draft",
      workflow: "manual-creation",
      title: "🐝".repeat(256),
      boardId: "board",
      origin: "/boards/board",
      dirty: false,
      pending: false,
      completed: true,
      operationOnly: false,
      corrupt: false,
    });
    expect(summarizeDraft("broken", "not a draft")).toMatchObject({
      workflow: "unknown",
      corrupt: true,
    });
  });
  it("continues native pages without loading draft bodies", async () => {
    const requests: unknown[] = [];
    const note = summarizeDraft("note-draft", {
      boardId: "board",
      buffer: { title: "First" },
    });
    const manual = summarizeDraft("manual-draft", {
      format: "manual-creation",
      value: { fields: { kind: "note", boardId: "board" }, dirty: true },
    });
    const store = createLocalDraftStore({
      native: async (request) => {
        requests.push(request);
        return request.offset === 0
          ? {
              items: [
                {
                  ...note,
                  noteId: null,
                  origin: null,
                  envelope: { body: "private" },
                },
              ],
              nextOffset: 100,
            }
          : { items: [manual], nextOffset: null };
      },
    });
    expect(await store.list("note")).toEqual([note, manual]);
    expect(requests).toEqual([
      { operation: "list", kind: "note", offset: 0 },
      { operation: "list", kind: "note", offset: 100 },
    ]);
  });
  it("lists all IndexedDB pages of summaries within an API and kind", async () => {
    const indexedDB = new IDBFactory();
    const store = createLocalDraftStore({ indexedDB, scope: "page-test" });
    const value = {
      format: "manual-creation",
      value: { fields: { kind: "agent", name: "Agent" }, dirty: true },
    };
    const ids = Array.from({ length: 101 }, (_, index) =>
      String(index).padStart(3, "0"),
    );
    await Promise.all(ids.map((id) => store.save("agent", id, value)));
    await store.save("team", "unrelated", value);
    expect(
      (await store.list("agent")).map(({ id, title }) => [id, title]),
    ).toEqual([...ids].reverse().map((id) => [id, "Agent"]));
    expect(
      await createLocalDraftStore({ indexedDB, scope: "other-api" }).list(
        "agent",
      ),
    ).toEqual([]);
  });
  it("delegates native persistence and never falls back when native storage fails", async () => {
    const requests: unknown[] = [];
    const native = async (request: unknown) => {
      requests.push(request);
      throw new Error("disk full");
    };
    const store = createLocalDraftStore({ native });
    await expect(store.save("note", "id", "text")).rejects.toThrow("disk full");
    expect(requests).toEqual([
      { operation: "save", kind: "note", id: "id", value: "text" },
    ]);
  });
});
