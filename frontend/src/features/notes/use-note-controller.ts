import { useEffect, useState } from "react";
import type { NotesApi } from "@/api/notes";
import {
  createNoteSaveController,
  type NoteControllerOptions,
  type NoteSaveController,
} from "./note-save-controller";

type ActiveDraft = { promise: Promise<NoteSaveController>; retainers: number };
const activeDrafts = new WeakMap<NotesApi, Map<string, ActiveDraft>>();

export function useNoteController(
  api: NotesApi,
  options: NoteControllerOptions | null,
  id: string,
) {
  const [controller, setController] = useState<NoteSaveController | null>(null);
  const ready = options !== null;
  useEffect(() => {
    if (!options) return;
    let drafts = activeDrafts.get(api);
    if (!drafts) {
      drafts = new Map();
      activeDrafts.set(api, drafts);
    }
    let entry = drafts.get(id);
    if (!entry) {
      entry = { promise: createNoteSaveController(options), retainers: 0 };
      drafts.set(id, entry);
    }
    const shared = entry;
    const registry = drafts;
    shared.retainers++;
    let attached = true;
    void shared.promise.then((next) => {
      if (!attached) return;
      next.resume();
      setController(next);
    });
    return () => {
      attached = false;
      if (--shared.retainers !== 0) return;
      void shared.promise.then(async (next) => {
        if (shared.retainers) return;
        await next.quiesce();
        if (shared.retainers) return;
        registry.delete(id);
        next.dispose();
      });
    };
    // The initialization input supplies a starting snapshot. Live data arrives separately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, id, ready]);
  return controller;
}
