import type { NoteSummary } from "@/api/notes";
import type { NoteDraftStore, NoteMutation } from "./note-save-controller";

export type CardMove = Extract<NoteMutation, { operation: "move" }>;

export async function loadCardMove(store: NoteDraftStore, note: NoteSummary) {
  const draft = await store.load(note.id);
  return draft?.operationOnly &&
    draft.noteId === note.id &&
    draft.boardId === note.boardId &&
    draft.pending?.operation === "move" &&
    draft.pending.noteId === note.id
    ? draft.pending
    : null;
}

export function persistCardMove(
  store: NoteDraftStore,
  note: NoteSummary,
  move: CardMove,
) {
  return store.save(note.id, {
    noteId: note.id,
    boardId: note.boardId,
    baseVersion: move.expectedVersion,
    revision: move.revision,
    operationOnly: true,
    pending: move,
    buffer: { title: note.title, content: "", statusId: note.statusId },
    draftUpdatedAt: Date.now(),
  });
}
