import { localDraftStore, type DraftSummary } from "@/state/local-drafts";
import type { CreationDraftKind, DraftStore } from "./creation-controller";

export type CreationStore = DraftStore & {
  list(kind: CreationDraftKind): Promise<DraftSummary[]>;
};
type Stored = { format: "manual-creation"; value: unknown };
function stored(value: unknown): value is Stored {
  return (
    !!value &&
    typeof value === "object" &&
    "format" in value &&
    value.format === "manual-creation" &&
    "value" in value
  );
}

// The note board chooser shares the allowed draft kind with the note editor.
export const creationDraftStore: CreationStore = {
  async load<T>(kind: CreationDraftKind, id: string) {
    const record = await localDraftStore.load(kind, id);
    if (record === null) return null;
    if (!stored(record)) throw new Error("draft_workflow_mismatch");
    return record.value as T;
  },
  async save(kind, id, value) {
    await localDraftStore.save(kind, id, { format: "manual-creation", value });
  },
  remove: localDraftStore.remove,
  async list(kind) {
    const records = await localDraftStore.list(kind);
    return records.filter(
      ({ workflow, corrupt }) => workflow === "manual-creation" || corrupt,
    );
  },
};
