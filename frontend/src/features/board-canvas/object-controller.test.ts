import { it, expect, vi } from "vitest";
import { ObjectController } from "./object-controller";
import {
  defaultObjectStyle,
  type ObjectBuffer,
  type ObjectDraft,
} from "./types";
it("hydrates the immutable image asset before sending edits queued during a lost upload response", async () => {
  const image: ObjectBuffer = {
    kind: "image",
    geometry: {
      frame: { x: 0, y: 0, w: 120, h: 120, z: 0 },
      assetId: "",
      alt: "old",
      lockAspect: true,
    },
    style: defaultObjectStyle,
  };
  let lost = true;
  const writes: any[] = [];
  const api = {
    get: vi.fn(),
    write: async (p: any) => {
      writes.push(structuredClone(p));
      if (lost) {
        lost = false;
        throw Error("lost");
      }
      if (p.operation === "update")
        expect(p.body.geometry.assetId).toBe("asset");
      return {
        ...image,
        ...(p.operation === "update" ? p.body : {}),
        geometry:
          p.operation === "update"
            ? p.body.geometry
            : { ...image.geometry, assetId: "asset" },
        id: "object",
        boardId: "board",
        version: p.version ? 2 : 1,
        deletedAt: null,
      };
    },
  };
  const draft: ObjectDraft = {
    format: "board-object",
    boardId: "board",
    buffer: image,
    revision: 0,
    dirty: true,
    blobRef: {
      id: "draft",
      hash: "a".repeat(64),
      size: 1,
      name: "a.png",
      type: "image/png",
    },
  };
  const c = new ObjectController(
    "board",
    "draft",
    api,
    { save: async () => {}, remove: async () => {} },
    image,
    draft,
  );
  await c.flush();
  c.edit({ ...image, geometry: { ...image.geometry, alt: "new" } });
  await c.flush();
  expect(writes[1]).toEqual(writes[0]);
  expect(c.snapshot().phase).toBe("saved");
  expect((c.snapshot().buffer.geometry as any).alt).toBe("new");
});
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

it("retains an uncertain inverse receipt by key even if another response arrives", async () => {
  let lost = true;
  const base = {
    ...buffer,
    id: "object",
    boardId: "board",
    version: 1,
    deletedAt: null,
  };
  const api = {
    get: async () => base,
    write: async (p: any) => {
      if (lost) {
        lost = false;
        throw Error("lost");
      }
      return { ...base, ...p.body, version: (p.version ?? 0) + 1 };
    },
  };
  const c = new ObjectController(
    "board",
    "draft",
    api as never,
    { save: async () => {}, remove: async () => {} },
    buffer as never,
    {
      format: "board-object",
      boardId: "board",
      base: base as never,
      buffer: buffer as never,
      revision: 0,
      dirty: false,
    },
  );
  await c.operation(
    "update",
    { geometry: buffer.geometry, style: buffer.style },
    true,
  );
  const key = c.pendingWrite()!.key;
  c.edit({ ...buffer, style: { ...buffer.style, color: "blue" } } as never);
  await c.flush();
  expect(c.resultFor(key)?.version).toBe(2);
});
