import { it, expect, vi } from "vitest";
import { TextController } from "./save-controller";
const buffer = {
  content: "First",
  style: { fontSize: 20, fontWeight: 400, align: "left", color: "default" },
  frame: { x: 0, y: 0, w: 336, h: 144, z: 0 },
} as const;
it("replays the immutable envelope before saving newer edits", async () => {
  const store = { save: vi.fn(async () => {}), remove: vi.fn(async () => {}) };
  const api = {
    write: vi
      .fn()
      .mockRejectedValueOnce(new Error("timeout"))
      .mockImplementation(async (p) => ({
        id: "text",
        version: p.version ? 2 : 1,
        ...p.body,
      })),
  };
  const c = new TextController("board", "draft", api as never, store, {
    ...buffer,
  });
  await c.flush();
  const first = api.write.mock.calls[0][0];
  c.edit({ ...buffer, content: "Second" });
  await c.flush();
  expect(api.write.mock.calls[1][0]).toEqual(first);
  expect(api.write.mock.calls[2][0].body.content).toBe("Second");
  expect(c.snapshot().phase).toBe("saved");
});
it("never sends data when durable storage fails", async () => {
  const api = { write: vi.fn() };
  const c = new TextController(
    "board",
    "draft",
    api as never,
    {
      save: async () => {
        throw Error("disk");
      },
      remove: async () => {},
    },
    buffer,
  );
  await c.flush();
  expect(api.write).not.toHaveBeenCalled();
  expect(c.snapshot().durable).toBe(false);
});
it("allows corrected edits after a definitive validation rejection", async () => {
  const { ApiError } = await import("@/api/types");
  const api = {
    write: vi
      .fn()
      .mockRejectedValueOnce(new ApiError(400, "invalid_request", "bad"))
      .mockImplementation(async (p) => ({ id: "text", version: 1, ...p.body })),
  };
  const c = new TextController(
    "board",
    "draft",
    api as never,
    { save: async () => {}, remove: async () => {} },
    buffer,
  );
  await c.flush();
  c.edit({ ...buffer, content: "corrected" });
  await c.flush();
  expect(api.write.mock.calls[1][0].body.content).toBe("corrected");
});
it("holds IME content locally without sending before composition ends", async () => {
  const api = {
    write: vi.fn(async (p) => ({ id: "text", version: 1, ...p.body })),
  };
  const c = new TextController(
    "board",
    "draft",
    api as never,
    { save: async () => {}, remove: async () => {} },
    buffer,
  );
  c.composition(true);
  c.edit({ ...buffer, content: "日本語" });
  await c.flush();
  expect(api.write).not.toHaveBeenCalled();
  c.composition(false);
  await c.flush();
  expect(c.snapshot().base?.content).toBe("日本語");
});
it("returns conversion even when placement acknowledges the receipt immediately", async () => {
  let version = 0;
  const api = {
    write: vi.fn(async (p) =>
      p.operation === "convert-to-note"
        ? {
            text: {
              id: "text",
              version: ++version,
              ...buffer,
              convertedAt: "now",
            },
            note: { id: "note", version: 1, deletedAt: null },
            conversionId: "conversion",
            suggestedFrame: buffer.frame,
          }
        : { id: "text", version: ++version, ...buffer },
    ),
  };
  const c = new TextController(
    "board",
    "draft",
    api as never,
    { save: async () => {}, remove: async () => {} },
    buffer,
  );
  await c.flush();
  c.subscribe(() => {
    if (c.snapshot().receipt) void c.acknowledgePlacement();
  });
  const result = await c.operation("convert-to-note", {
    title: "Note",
    statusId: "status",
  });
  expect(result).toHaveProperty("conversionId", "conversion");
});
it("does not mark a newer unsaved revision durable when an older write completes", async () => {
  let release!: () => void;
  let n = 0;
  const store = {
    save: vi.fn(() =>
      ++n === 1
        ? new Promise<void>((r) => (release = r))
        : new Promise<void>(() => {}),
    ),
    remove: async () => {},
  };
  const c = new TextController(
    "board",
    "draft",
    { write: vi.fn() } as never,
    store,
    buffer,
  );
  c.composition(true);
  c.edit({ ...buffer, content: "older" });
  await Promise.resolve();
  await Promise.resolve();
  c.edit({ ...buffer, content: "newer" });
  release();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(c.snapshot().durable).toBe(false);
});
it("resolves using the version actually compared, not an unseen newer remote version", async () => {
  const { ApiError } = await import("@/api/types");
  let version = 2;
  const base = {
    id: "text",
    version: 1,
    ...buffer,
    deletedAt: null,
    convertedAt: null,
  };
  const api = {
    get: vi.fn(async () => ({ ...base, version })),
    write: vi
      .fn()
      .mockRejectedValue(new ApiError(412, "version_conflict", "changed")),
  };
  const c = new TextController(
    "board",
    "draft",
    api as never,
    { save: async () => {}, remove: async () => {} },
    buffer,
    {
      format: "board-text",
      boardId: "board",
      buffer: { ...buffer },
      base: base as never,
      revision: 0,
      dirty: false,
    },
  );
  c.edit({ ...buffer, content: "mine" });
  await c.flush();
  await c.remote();
  version = 3;
  await c.resolve(true);
  expect(api.write.mock.calls.at(-1)?.[0].version).toBe(2);
});
