import { it, expect, vi } from "vitest";
import { TextController } from "./save-controller";
import { TextHistory } from "./history";
const buffer = {
  content: "one",
  style: { fontSize: 20, fontWeight: 400, align: "left", color: "default" },
  frame: { x: 0, y: 0, w: 336, h: 144, z: 0 },
} as const;
it("groups adjacent typing and caps the retained history", () => {
  const h = new TextHistory();
  const controller = {} as TextController;
  h.record({
    controller,
    before: buffer,
    after: { ...buffer, content: "two" },
    time: 100,
    kind: "typing",
  });
  h.record({
    controller,
    before: { ...buffer, content: "two" },
    after: { ...buffer, content: "three" },
    time: 200,
    kind: "typing",
  });
  expect(h.undoStack).toHaveLength(1);
  h.close();
  for (let i = 0; i < 120; i++)
    h.record({
      controller,
      before: buffer,
      after: buffer,
      time: i,
      kind: "change",
    });
  expect(h.undoStack).toHaveLength(100);
});
it("undoing creation deletes and redo restores the same server identity", async () => {
  let version = 0;
  const api = {
    write: vi.fn(async (p) => ({
      id: "same-id",
      version: ++version,
      ...buffer,
      deletedAt: p.operation === "delete" ? "now" : null,
    })),
  };
  const c = new TextController(
    "board",
    "draft",
    api as never,
    { save: async () => {}, remove: async () => {} },
    buffer,
  );
  await c.flush();
  const h = new TextHistory();
  h.record({
    controller: c,
    before: null,
    after: buffer,
    time: 0,
    kind: "change",
  });
  await h.travel();
  expect(h.error).toBeUndefined();
  expect(c.snapshot().base?.deletedAt).toBe("now");
  await h.travel(true);
  expect(c.snapshot().base?.id).toBe("same-id");
  expect(c.snapshot().base?.deletedAt).toBeNull();
});
it("does not discard a newly attempted command during a slow undo", async () => {
  let release!: (v: unknown) => void;
  const api = { write: vi.fn(() => new Promise((r) => (release = r))) };
  const base = {
    id: "text",
    version: 1,
    ...buffer,
    content: "two",
    deletedAt: null,
  };
  const c = new TextController(
    "board",
    "draft",
    api as never,
    { save: async () => {}, remove: async () => {} },
    base,
    {
      format: "board-text",
      boardId: "board",
      base: base as never,
      buffer: base,
      revision: 0,
      dirty: false,
    },
  );
  const h = new TextHistory();
  h.record({
    controller: c,
    before: buffer,
    after: base,
    time: 0,
    kind: "change",
  });
  const run = h.travel();
  await vi.waitFor(() => expect(api.write).toHaveBeenCalled());
  expect(
    h.record({
      controller: c,
      before: base,
      after: { ...buffer, content: "three" },
      time: 1,
      kind: "typing",
    }),
  ).toBe(false);
  release({ ...base, version: 2, ...buffer });
  await run;
  expect(h.undoStack).toHaveLength(0);
  expect(h.redoStack).toHaveLength(1);
});
