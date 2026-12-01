import { localDraftStore } from "@/state/local-drafts";
import type { ObjectDraft } from "./types";
export function validateObjectDraft(value: unknown): ObjectDraft {
  const d = value as ObjectDraft;
  if (
    !d ||
    d.format !== "board-object" ||
    typeof d.boardId !== "string" ||
    !d.buffer ||
    !["shape", "stroke", "arrow", "connector", "image"].includes(
      d.buffer.kind,
    ) ||
    !d.buffer.geometry ||
    !d.buffer.style ||
    !Number.isSafeInteger(d.revision) ||
    d.revision < 0 ||
    typeof d.dirty !== "boolean"
  )
    throw Error("invalid_board_object_draft");
  if (
    d.pending &&
    (d.pending.boardId !== d.boardId ||
      !d.pending.key ||
      !["create", "image", "update", "delete", "restore"].includes(
        d.pending.operation,
      ))
  )
    throw Error("invalid_board_object_pending");
  return d;
}
export const objectDraftStore = {
  save: (id: string, d: ObjectDraft) =>
    localDraftStore.save("board-object", id, d),
  remove: (id: string) => localDraftStore.remove("board-object", id),
  list: () => localDraftStore.list("board-object"),
  load: async (id: string) => {
    const value = await localDraftStore.load("board-object", id);
    return value === null ? null : validateObjectDraft(value);
  },
};
