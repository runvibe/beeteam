import { it, expect } from "vitest";
import { ObjectController } from "./object-controller";
import { objectCommand } from "./object-history-adapter";
import {
  defaultObjectStyle,
  type ObjectBuffer,
  type BoardObject,
} from "./types";
it("redo of a newly uploaded image retains its confirmed immutable asset", async () => {
  const initial: ObjectBuffer = {
    kind: "image",
    geometry: {
      frame: { x: 0, y: 0, w: 120, h: 120, z: 0 },
      assetId: "",
      alt: "sample",
      lockAspect: true,
    },
    style: defaultObjectStyle,
  };
  let row = {
    ...initial,
    id: "object",
    boardId: "board",
    version: 1,
    deletedAt: null,
    geometry: { ...initial.geometry, assetId: "asset" },
  } as BoardObject;
  const c = new ObjectController(
    "board",
    "draft",
    {
      get: async () => row,
      write: async (write) => {
        if (
          write.operation === "update" &&
          (write.body as any).geometry.assetId !== "asset"
        )
          throw Error("immutable_asset");
        row = {
          ...row,
          ...write.body,
          version: row.version + 1,
          deletedAt: write.operation === "delete" ? "now" : null,
        } as BoardObject;
        return row;
      },
    },
    { save: async () => {}, remove: async () => {} },
    row,
    {
      format: "board-object",
      boardId: "board",
      base: row,
      buffer: row,
      revision: 0,
      dirty: false,
    },
  );
  const command = objectCommand(c, null, initial);
  await command.undo();
  await command.redo();
  expect(row.deletedAt).toBeNull();
  expect((row.geometry as any).assetId).toBe("asset");
});
