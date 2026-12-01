import { waitFor } from "@testing-library/react";
import { it, expect, vi, beforeEach } from "vitest";
import { CanvasSession } from "./session";
import { TextSession } from "../board-text/use-board-texts";
import { defaultObjectStyle, type ObjectBuffer } from "./types";
const mock = vi.hoisted(() => ({ fail: true, remove: vi.fn(async () => {}) }));
beforeEach(() => {
  mock.fail = true;
  mock.remove.mockClear();
});
vi.mock("./binary-draft-store", () => ({
  canvasScope: () => "test",
  binaryDraftStore: { remove: mock.remove },
}));
vi.mock("./object-draft-store", () => ({
  objectDraftStore: {
    save: async () => {
      if (mock.fail) throw Error("quota");
    },
    remove: async () => {},
    list: async () => [],
  },
}));
it("keeps an uploaded file's in-memory draft visible when metadata storage fails and sends nothing", async () => {
  const text = new TextSession("board", {} as never);
  text.lease.status = "owner";
  const api = { write: vi.fn() };
  const session = new CanvasSession("board", api as never, text);
  const buffer: ObjectBuffer = {
    kind: "image",
    geometry: {
      frame: { x: 0, y: 0, w: 120, h: 120, z: 0 },
      assetId: "",
      alt: "file",
      lockAspect: true,
    },
    style: defaultObjectStyle,
  };
  const c = await session.image(buffer, {
    id: "draft",
    hash: "a".repeat(64),
    size: 4,
    name: "file.png",
    type: "image/png",
  });
  expect(c.snapshot().durable).toBe(false);
  expect(session.summaries([])).toHaveLength(1);
  expect(api.write).not.toHaveBeenCalled();
});

it("rejects a gesture from the previous remote epoch without overwriting the new base", async () => {
  mock.fail = false;
  const text = new TextSession("board", {} as never);
  text.lease.status = "owner";
  const api = { write: vi.fn() };
  const session = new CanvasSession("board", api as never, text);
  const buffer: ObjectBuffer = {
    kind: "shape",
    geometry: {
      shape: "rectangle",
      frame: { x: 0, y: 0, w: 120, h: 120, z: 0 },
    },
    style: defaultObjectStyle,
  };
  const base = {
    ...buffer,
    id: "object",
    boardId: "board",
    version: 1,
    deletedAt: null,
  };
  const c = session.add("draft", buffer, {
    format: "board-object",
    boardId: "board",
    base,
    buffer,
    revision: 0,
    dirty: false,
  });
  const expected = { version: 1, baseEpoch: c.snapshot().baseEpoch };
  await c.acceptRemote(
    { ...base, version: 2, style: { ...defaultObjectStyle, color: "blue" } },
    false,
  );
  (session.edit as any)(c, buffer, expected);
  expect(c.snapshot().buffer.style.color).toBe("blue");
  expect(c.isDirty()).toBe(false);
});
it("releases confirmed image bytes after retrying the controller directly", async () => {
  mock.fail = false;
  const text = new TextSession("board", {} as never);
  text.lease.status = "owner";
  let lost = true;
  const buffer: ObjectBuffer = {
    kind: "image",
    geometry: {
      frame: { x: 0, y: 0, w: 120, h: 120, z: 0 },
      assetId: "",
      alt: "file",
      lockAspect: true,
    },
    style: defaultObjectStyle,
  };
  const api = {
    write: async () => {
      if (lost) {
        lost = false;
        throw Error("lost");
      }
      return {
        ...buffer,
        geometry: { ...buffer.geometry, assetId: "asset" },
        id: "object",
        boardId: "board",
        version: 1,
        deletedAt: null,
      };
    },
  };
  const session = new CanvasSession("board", api as never, text);
  const c = await session.image(buffer, {
    id: "draft",
    hash: "a".repeat(64),
    size: 4,
    name: "file.png",
    type: "image/png",
  });
  expect(mock.remove).not.toHaveBeenCalled();
  await c.flush();
  await waitFor(() => expect(mock.remove).toHaveBeenCalledWith("draft"));
});
