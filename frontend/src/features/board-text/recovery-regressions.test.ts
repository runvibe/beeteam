import { it, expect, vi } from "vitest";
import { TextSession } from "./use-board-texts";
import { ApiError } from "@/api/types";
import { summaryOf } from "./types";
vi.mock("./draft-store", () => ({
  textDraftStore: {
    save: vi.fn(async () => {}),
    remove: async () => {},
    list: async () => [],
    load: async () => null,
  },
}));
const buffer = {
  content: "old",
  style: { fontSize: 20, fontWeight: 400, align: "left", color: "default" },
  frame: { x: 0, y: 0, w: 336, h: 144, z: 0 },
} as const;
const base = {
  ...buffer,
  id: "text",
  boardId: "board",
  version: 1,
  deletedAt: null,
  convertedAt: null,
  convertedNoteId: null,
  conversionId: null,
};
function setup(api: unknown) {
  const s = new TextSession("board", api as never);
  s.lease.status = "owner";
  const c = s.add("draft", buffer, {
    format: "board-text",
    boardId: "board",
    buffer,
    base,
    revision: 0,
    dirty: false,
  });
  return { s, c };
}
it("invalidates old history after explicitly accepting a remote version", async () => {
  const { s, c } = setup({
    get: async () => ({ ...base, version: 2, content: "remote" }),
    write: async () => {
      throw new ApiError(412, "version_conflict", "changed");
    },
  });
  s.history.record({
    controller: c,
    before: buffer,
    after: { ...buffer, content: "mine" },
    kind: "change",
    time: 1,
  });
  c.edit({ ...buffer, content: "mine" });
  await c.flush();
  await c.resolve(false);
  expect(s.history.undoStack).toHaveLength(0);
  expect(c.snapshot().buffer.content).toBe("remote");
});
it("refreshes clean cached documents and tombstones from newer collection versions", async () => {
  const remote = { ...base, version: 2, content: "remote", deletedAt: "now" };
  const { s, c } = setup({ get: async () => remote });
  await s.reconcile([summaryOf(remote)]);
  expect(c.snapshot().buffer.content).toBe("remote");
  expect(s.summaries([summaryOf(remote)])).toHaveLength(0);
});
it.each(["convert-to-note", "delete"] as const)(
  "records confirmed %s after a delayed replay",
  async (operation) => {
    const result =
      operation === "delete"
        ? { ...base, version: 2, deletedAt: "now" }
        : {
            text: { ...base, version: 2, convertedAt: "now" },
            note: { id: "note", version: 1, deletedAt: null },
            conversionId: "conversion",
            suggestedFrame: buffer.frame,
          };
    const api = {
      write: vi
        .fn()
        .mockRejectedValueOnce(Error("timeout"))
        .mockResolvedValue(result),
    };
    const { s, c } = setup(api);
    await c.operation(operation, {});
    expect(s.history.undoStack).toHaveLength(0);
    await c.flush();
    expect(s.history.undoStack).toHaveLength(1);
  },
);

it("a read-only tab never writes another tabs recovery file while refreshing", async () => {
  const { textDraftStore } = await import("./draft-store");
  const before = vi.mocked(textDraftStore.save).mock.calls.length;
  const remote = { ...base, version: 2, content: "remote" };
  const s = new TextSession("board", { get: async () => remote } as never);
  s.add("draft", buffer, {
    format: "board-text",
    boardId: "board",
    buffer,
    base,
    revision: 0,
    dirty: false,
  });
  await s.reconcile([summaryOf(remote)]);
  expect(vi.mocked(textDraftStore.save).mock.calls.length).toBe(before);
});
