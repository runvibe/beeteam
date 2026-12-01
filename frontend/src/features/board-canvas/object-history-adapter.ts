import { v7 } from "uuid";
import { ObjectController } from "./object-controller";
import { type ObjectBuffer, type ObjectWrite } from "./types";
import { nextCanvasOrder } from "./history-sequence";
import type { CanvasCommand } from "./history";
export function objectCommand(
  c: ObjectController,
  before: ObjectBuffer | null,
  after: ObjectBuffer | null,
  order = nextCanvasOrder(),
): CanvasCommand {
  let steps:
      | { operation: "delete" | "restore" | "update"; body: object }[]
      | undefined,
    index = 0,
    pendingKey: string | undefined,
    direction: boolean | undefined;
  async function travel(redo: boolean) {
    await c.flush();
    if (c.hasPending() || c.isDirty() || c.snapshot().phase === "conflict")
      throw Error("history_conflict");
    const value = structuredClone(redo ? after : before);
    if (value?.kind === "image" && c.snapshot().base?.kind === "image")
      value.geometry.assetId = (
        c.snapshot().base!.geometry as { assetId: string }
      ).assetId;
    if (direction !== undefined && direction !== redo)
      throw Error("history_direction_pending");
    direction = redo;
    steps ??=
      value === null
        ? [{ operation: "delete", body: {} }]
        : [
            ...(c.snapshot().base?.deletedAt
              ? [{ operation: "restore" as const, body: {} }]
              : []),
            {
              operation: "update",
              body: { geometry: value.geometry, style: value.style },
            },
          ];
    while (index < steps.length) {
      const step = steps[index];
      const result = pendingKey
        ? c.resultFor(pendingKey)
        : await c.operation(step.operation, step.body, true);
      if (!result) {
        pendingKey = c.pendingWrite()?.key;
        throw Error("history_conflict");
      }
      if (pendingKey) c.consumeResult(pendingKey);
      index++;
      pendingKey = undefined;
    }
    steps = undefined;
    index = 0;
    direction = undefined;
  }
  return {
    id: v7(),
    resourceKey: `object:${c.draftId}`,
    order,
    bytes: () =>
      new TextEncoder().encode(JSON.stringify([before, after])).length,
    undo: () => travel(false),
    redo: () => travel(true),
  };
}
export type ObjectHistoryWrite = ObjectWrite & { order?: number };
