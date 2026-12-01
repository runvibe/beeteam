import { it, expect, vi } from "vitest";
import { CanvasSession } from "./session";
import { TextSession } from "../board-text/use-board-texts";
import { defaultObjectStyle, type ObjectBuffer } from "./types";
vi.mock("./object-draft-store", () => ({
  objectDraftStore: {
    save: async () => {
      throw Error("quota");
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
