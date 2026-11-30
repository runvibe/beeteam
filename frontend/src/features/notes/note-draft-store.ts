import { localDraftStore, type DraftSummary } from "@/state/local-drafts";
import type { NoteDraft, NoteDraftStore } from "./note-save-controller";

export type NoteDraftList = NoteDraftStore & {
  list(): Promise<DraftSummary[]>;
};
export const noteDraftStore: NoteDraftList = {
  load: (id) => localDraftStore.load<NoteDraft>("note", id),
  save: (id, value) => localDraftStore.save("note", id, value),
  remove: (id) => localDraftStore.remove("note", id),
  list: () => localDraftStore.list("note"),
};
