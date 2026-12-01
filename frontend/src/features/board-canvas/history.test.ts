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
