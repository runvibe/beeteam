import { localDraftStore } from "@/state/local-drafts";
import type { TextDraft, TextBuffer } from "./types";
function buffer(value: unknown): value is TextBuffer {
  const b = value as TextBuffer | undefined;
  if (
    !b ||
    typeof b.content !== "string" ||
    b.content.includes("\0") ||
    new TextEncoder().encode(b.content).length > 65536 ||
    !b.style ||
    !b.frame
  )
    return false;
  const s = b.style,
    f = b.frame;
  return (
    [16, 20, 28, 40, 56].includes(s.fontSize) &&
    [400, 700].includes(s.fontWeight) &&
    ["left", "center", "right"].includes(s.align) &&
    ["default", "muted", "accent", "red", "amber", "green", "blue"].includes(
      s.color,
    ) &&
    [
      [f.x, -999996, 999996],
      [f.y, -999996, 999996],
      [f.w, 120, 2400],
      [f.h, 48, 1992],
    ].every(
      ([n, min, max]) =>
        Number.isFinite(n) && n % 12 === 0 && n >= min && n <= max,
    ) &&
    Number.isSafeInteger(f.z) &&
    f.z >= 0
  );
}
export function validateDraft(value: unknown): TextDraft {
  const d = value as TextDraft | undefined;
  if (
    !d ||
    d.format !== "board-text" ||
    typeof d.boardId !== "string" ||
    !buffer(d.buffer) ||
    !Number.isSafeInteger(d.revision) ||
    d.revision < 0 ||
    typeof d.dirty !== "boolean"
  )
    throw Error("invalid_board_text_draft");
  if (
    d.base &&
    (!buffer(d.base) ||
      typeof d.base.id !== "string" ||
      !Number.isSafeInteger(d.base.version) ||
      d.base.version < 1)
  )
    throw Error("invalid_board_text_draft");
  if (
    d.pending &&
    (![
      "create",
      "update",
      "delete",
      "restore",
      "convert-to-note",
      "conversion/undo",
      "conversion/redo",
    ].includes(d.pending.operation) ||
      typeof d.pending.key !== "string" ||
      !d.pending.body ||
      typeof d.pending.body !== "object" ||
      d.pending.boardId !== d.boardId)
  )
    throw Error("invalid_board_text_draft");
  return d;
}
export const textDraftStore = {
  save: (id: string, draft: TextDraft) =>
    localDraftStore.save("board-text", id, draft),
  remove: (id: string) => localDraftStore.remove("board-text", id),
  list: () => localDraftStore.list("board-text"),
  load: async (id: string) => {
    const value = await localDraftStore.load<unknown>("board-text", id);
    return value === null ? null : validateDraft(value);
  },
};
