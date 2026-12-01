import { it, expect, vi } from "vitest";
import { ObjectController } from "./object-controller";
const buffer = {
  kind: "shape",
  geometry: { frame: { x: 0, y: 0, w: 120, h: 120, z: 0 }, shape: "rectangle" },
  style: {
    color: "default",
    width: 2,
    fill: "none",
    opacity: 1,
    dash: "solid",
    start: "none",
    end: "none",
  },
} as const;
it("replays the exact uncertain envelope before newer geometry", async () => {
  const calls: unknown[] = [];
  let first = true;
  const api = {
    write: vi.fn(async (p: any) => {
      calls.push(structuredClone(p));
      if (first) {
        first = false;
        throw Error("lost response");
      }
      return {
        ...buffer,
        ...p.body,
        id: "object",
        boardId: "board",
        version: p.version ? 2 : 1,
        deletedAt: null,
      };
    }),
  };
  const store = { save: vi.fn(async () => {}), remove: vi.fn(async () => {}) };
  const c = new ObjectController(
    "board",
    "draft",
    api as never,
    store,
    buffer as never,
  );
  await c.flush();
  expect(c.snapshot().phase).toBe("offline");
  c.edit({
    ...buffer,
    geometry: {
      ...buffer.geometry,
      frame: { ...buffer.geometry.frame, x: 24 },
    },
  } as never);
  await c.flush();
  expect(calls[1]).toEqual(calls[0]);
  expect((calls[2] as any).body.geometry.frame.x).toBe(24);
  expect(c.snapshot().base?.version).toBe(2);
});
it("never sends before durable storage and never publishes incomplete strokes", async () => {
  const api = { write: vi.fn() };
  const store = {
    save: vi.fn(async () => {
      throw Error("quota");
    }),
    remove: vi.fn(),
  };
  const c = new ObjectController(
    "board",
    "draft",
    api as never,
    store,
    buffer as never,
  );
  await c.flush();
  expect(api.write).not.toHaveBeenCalled();
  expect(c.snapshot().durable).toBe(false);
  const d = new ObjectController(
    "board",
    "stroke",
    api as never,
    { save: async () => {}, remove: async () => {} },
    buffer as never,
  );
  await d.checkpoint(buffer as never);
  await d.flush();
  expect(api.write).not.toHaveBeenCalled();
  expect(d.snapshot().incomplete).toBe(true);
});
