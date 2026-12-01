import { it, expect, vi } from "vitest";
import { CanvasHistory } from "./history";
it("keeps local order despite late confirmations and retains failed undo", async () => {
  const h = new CanvasHistory(async () => {});
  const calls: string[] = [];
  const a = {
    id: "a",
    resourceKey: "text",
    order: 1,
    bytes: () => 10,
    undo: async () => {
      calls.push("a");
    },
    redo: async () => {},
  };
  const b = {
    id: "b",
    resourceKey: "shape",
    order: 2,
    bytes: () => 10,
    undo: vi
      .fn()
      .mockRejectedValueOnce(Error("lost"))
      .mockImplementation(async () => {
        calls.push("b");
      }),
    redo: async () => {},
  };
  h.record(b);
  h.record(a);
  await h.travel();
  expect(h.undoStack).toHaveLength(2);
  await h.travel();
  await h.travel();
  expect(calls).toEqual(["b", "a"]);
  expect(h.redoStack).toHaveLength(2);
  h.invalidate("text");
  expect(h.redoStack).toHaveLength(1);
});

it("blocks fresh actions while an inverse is uncertain, then unblocks after retry", async () => {
  const h = new CanvasHistory(async () => {});
  let fail = true;
  const command = {
    id: "one",
    resourceKey: "object:one",
    order: 1,
    bytes: () => 1,
    undo: async () => {
      if (fail) {
        fail = false;
        throw Error("lost");
      }
    },
    redo: async () => {},
  };
  h.record(command);
  await h.travel();
  expect((h as any).pending).toBe(command);
  h.record({ ...command, id: "two", order: 2 });
  expect(h.undoStack).toHaveLength(1);
  await h.travel();
  expect((h as any).pending).toBeUndefined();
  expect(h.redoStack).toHaveLength(1);
});
