import { useEffect, useRef, useState, type DragEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { v7 } from "uuid";
import { useApi } from "@/api/context";
import { ApiError, type Task, type ManualTaskMove } from "@/api/types";
import { localDraftStore } from "@/state/local-drafts";
import { t } from "@/i18n";
import { useNoteDrag } from "./notes/note-board-drag";
import { noteDragPreview } from "./notes/note-drag-preview";
import "./notes/note-card.css";

type Payload = ManualTaskMove;
export type TaskMoveDraft = {
  format: "task-move"; taskId: string; boardId: string; title: string;
  pending: { payload: Payload; key: string; expectedVersion: number };
};
export type TaskMoveStore = {
  load(id: string): Promise<TaskMoveDraft | null>;
  save(id: string, value: TaskMoveDraft): Promise<void>;
  remove(id: string): Promise<void>;
};
const store: TaskMoveStore = {
  load: id => localDraftStore.load("task", id),
  save: (id, value) => localDraftStore.save("task", id, value),
  remove: id => localDraftStore.remove("task", id),
};
const active = new Set<string>();
const families = new Set(["tasks", "task-overview", "timeline", "timeline-points", "board-cards", "board-cards-first", "board-overview"]);
export function useTaskCardMove(task: Task, enabled: boolean, drafts: TaskMoveStore = store) {
  const api = useApi();
  const client = useQueryClient();
  const drag = useNoteDrag();
  const [pending, setPending] = useState<TaskMoveDraft | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = useRef<(() => void) | null>(null);
  const movable = enabled && !!api.moveTaskManually && !task.archivedAt && !task.deletedAt;
  async function load() {
    const found = await drafts.load(task.id);
    const payload = found?.pending?.payload;
    const anchor = payload && ("beforeCardId" in payload ? payload.beforeCardId : payload.beforeTaskId);
    if (found && (found.format !== "task-move" || found.taskId !== task.id || found.boardId !== task.boardId || !found.pending?.key || !Number.isSafeInteger(found.pending.expectedVersion) || typeof payload?.statusId !== "string" || !(anchor === null || typeof anchor === "string"))) throw new Error(t("notes.storageUnavailable"));
    return found;
  }
  useEffect(() => {
    if (!movable) return;
    let live = true;
    setChecking(true);
    void load().then(found => { if (live) { setPending(found); setError(null); setChecking(false); } })
      .catch(() => { if (live) setError(t("notes.storageUnavailable")); });
    return () => { live = false; };
  }, [movable, drafts, task.id, task.boardId]);
  useEffect(() => () => preview.current?.(), []);
  async function invalidate() {
    await client.invalidateQueries({ predicate: ({ queryKey: [family] }) => typeof family === "string" && families.has(family) });
  }
  async function move(payload: Payload) {
    if (!api.moveTaskManually || !movable || active.has(task.id)) return;
    active.add(task.id); setBusy(true); setError(null);
    let draft = pending;
    try {
      draft ??= await load();
      draft ??= { format: "task-move", taskId: task.id, boardId: task.boardId, title: task.title, pending: { payload, key: v7(), expectedVersion: task.version } };
      await drafts.save(task.id, draft);
      setPending(draft);
      const request = draft.pending;
      await api.moveTaskManually(task.id, request.payload, request.expectedVersion, request.key);
      await drafts.remove(task.id);
      setPending(null);
      await invalidate();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500 && ![408, 425, 429].includes(cause.status)) {
        await drafts.remove(task.id).catch(() => {});
        setPending(null);
        if ([404, 409, 412].includes(cause.status)) await invalidate();
      }
      setError(cause instanceof Error ? cause.message : t("notes.savePhase.error"));
    } finally { active.delete(task.id); setBusy(false); }
  }
  const draggable = !!drag && movable && !checking && !busy && !pending && !drag.moving;
  const origin = drag?.dragged?.kind === "task" && drag.dragged.id === task.id;
  return {
    draggable, origin, busy, error,
    retry: pending && !busy && movable ? () => void move(pending.pending.payload) : undefined,
    onDragStart(event: DragEvent<HTMLElement>) {
      if (!draggable || !drag || (event.target as Element).closest("button, select")) { event.preventDefault(); return; }
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", task.id);
      preview.current?.();
      preview.current = noteDragPreview(event.currentTarget, event.dataTransfer, event.clientX, event.clientY);
      drag.setDragged({ kind: "task", id: task.id, boardId: task.boardId, parentId: task.parentId, height: event.currentTarget.getBoundingClientRect().height, move });
    },
    onDragEnd() { preview.current?.(); drag?.setDragged(null); },
  };
}
