import { createContext, useContext, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import type { MoveNote } from "@/api/notes";
import type { ManualTaskMove } from "@/api/types";
import { t } from "@/i18n";
import { mixedDropPosition } from "../board-card-order";
import { useBoardDragScroll } from "../board-drag-scroll";

type DraggedNote = { kind?: "note"; id: string; boardId: string; height?: number; move(payload: MoveNote): Promise<void> };
type DraggedTask = { kind: "task"; id: string; boardId: string; parentId: string | null; height?: number; move(payload: ManualTaskMove): Promise<void> };
type DraggedCard = DraggedNote | DraggedTask;
type MoveCard = MoveNote | ManualTaskMove;
type Insertion = { statusId: string; beforeCardId: string | null; height: number; label?: string };
const Context = createContext<{ dragged: DraggedCard | null; setDragged(value: DraggedCard | null): void; moving: boolean; commit(note: DraggedCard, payload: MoveCard): Promise<void>; insertion: Insertion | null; setInsertion(value: Insertion | null): void } | null>(null);
export function NoteDragProvider({ children }: { children: ReactNode }) {
  const [dragged, setDragged] = useState<DraggedCard | null>(null);
  const [moving, setMoving] = useState(false);
  const [insertion, setInsertion] = useState<Insertion | null>(null);
  async function commit(note: DraggedCard, payload: MoveCard) {
    setMoving(true);
    setDragged(null);
    setInsertion(null);
    try { if (note.kind === "task" && ("beforeTaskId" in payload || "beforeCardId" in payload)) await note.move(payload as ManualTaskMove);
      else if (note.kind !== "task" && !("beforeTaskId" in payload)) await note.move(payload); } finally { setMoving(false); }
  }
  return <Context.Provider value={{ dragged, setDragged(value) { setDragged(value); if (!value) setInsertion(null); }, moving, commit, insertion, setInsertion }}>{children}</Context.Provider>;
}
export const useNoteDrag = () => useContext(Context);

export function BoardInsertionPlaceholder({ statusId, beforeCardId }: { statusId: string; beforeCardId: string | null }) {
  const insertion = useNoteDrag()?.insertion;
  if (!insertion || insertion.statusId !== statusId || insertion.beforeCardId !== beforeCardId) return null;
  return <div className="board-insertion-placeholder" data-board-insertion-placeholder data-before-card-id={beforeCardId ?? ""}
    style={{ height: insertion.height }} aria-hidden="true"><span>{t("notes.dropHere", { column: insertion.label ?? "" })}</span></div>;
}

// The same geometry drives the preview and the persisted insertion anchor.
export function noteDropPosition(column: HTMLElement, y: number, movingId: string, canAppend: boolean) {
  const cards = Array.from(column.querySelectorAll<HTMLElement>("[data-note-id]"))
    .filter(card => card.dataset.noteId !== movingId);
  const before = cards.find(card => { const rect = card.getBoundingClientRect(); return y < rect.top + rect.height / 2; });
  const last = cards.at(-1);
  const anchor = before ?? (!canAppend ? last : undefined);
  const scroll = column.querySelector<HTMLElement>(".kanban-column-scroll");
  const top = anchor?.getBoundingClientRect().top ?? last?.getBoundingClientRect().bottom ?? scroll?.getBoundingClientRect().top ?? column.getBoundingClientRect().top;
  return { valid: canAppend || cards.length > 0, beforeNoteId: anchor?.dataset.noteId ?? null, top: top - column.getBoundingClientRect().top + column.scrollTop };
}

export function taskDropPosition(column: HTMLElement, y: number, movingId: string, parentId: string | null, canAppend: boolean) {
  const cards = Array.from(column.querySelectorAll<HTMLElement>("[data-board-task-id]"))
    .filter(card => card.dataset.boardTaskId !== movingId && card.dataset.parentId === (parentId ?? ""));
  const before = cards.find(card => { const rect = card.getBoundingClientRect(); return y < rect.top + rect.height / 2; });
  const last = cards.at(-1);
  const anchor = before ?? (!canAppend ? last : undefined);
  const end = Array.from(column.querySelectorAll<HTMLElement>("[data-note-id], [data-board-task-id]")).filter(card => card.dataset.boardTaskId !== movingId).at(-1);
  const scroll = column.querySelector<HTMLElement>(".kanban-column-scroll");
  const top = anchor?.getBoundingClientRect().top ?? end?.getBoundingClientRect().bottom ?? scroll?.getBoundingClientRect().top ?? column.getBoundingClientRect().top;
  return { valid: canAppend || cards.length > 0, beforeTaskId: anchor?.dataset.boardTaskId ?? null, top: top - column.getBoundingClientRect().top + column.scrollTop };
}

export function NoteDropColumn({ boardId, statusId, disabled, label, canAppend = true, canAppendTasks = true, mixedOrder = false, canAppendCards = true, children }: {
  boardId: string; statusId: string; disabled: boolean; label?: string; canAppend?: boolean; canAppendTasks?: boolean; mixedOrder?: boolean; canAppendCards?: boolean; children: ReactNode;
}) {
  const drag = useNoteDrag();
  const marker = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  useEffect(() => { if (!drag?.dragged) setOver(false); }, [drag?.dragged]);
  const allowed = !disabled && !drag?.moving && drag?.dragged?.boardId === boardId;
  function locate(column: HTMLElement, y: number) {
    const card = drag!.dragged!;
    return mixedOrder ? mixedDropPosition(column, y, card.id, canAppendCards) : card.kind === "task"
      ? taskDropPosition(column, y, card.id, card.parentId, canAppendTasks)
      : noteDropPosition(column, y, card.id, canAppend);
  }
  function updateInsertion(column: HTMLElement, y: number) {
    const position = locate(column, y);
    if (!position.valid) { setOver(false); if (drag?.insertion?.statusId === statusId) drag.setInsertion(null); return position; }
    if (marker.current) marker.current.style.transform = `translateY(${position.top}px)`;
    if (drag?.dragged && "beforeCardId" in position && (drag.insertion?.statusId !== statusId || drag.insertion.beforeCardId !== position.beforeCardId)) {
      drag.setInsertion({ statusId, beforeCardId: position.beforeCardId, height: Math.max(80, drag.dragged.height ?? 128), label });
    }
    setOver(true);
    return position;
  }
  const scrolling = useBoardDragScroll(mixedOrder && allowed, (column, y) => { updateInsertion(column, y); });
  function clearInsertion() { scrolling.stop(); setOver(false); if (drag?.insertion?.statusId === statusId) drag.setInsertion(null); }
  function preview(event: DragEvent<HTMLElement>) {
    if (!allowed || !drag?.dragged) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const position = updateInsertion(event.currentTarget, event.clientY);
    if (!position.valid) { clearInsertion(); event.dataTransfer.dropEffect = "none"; return; }
    if (mixedOrder) scrolling.track(event.currentTarget, event.clientX, event.clientY);
  }
  function drop(event: DragEvent<HTMLElement>) {
    if (!allowed || !drag?.dragged) return;
    event.preventDefault();
    const position = locate(event.currentTarget, event.clientY);
    if (!position.valid) { clearInsertion(); return; }
    const moving = drag.dragged;
    scrolling.stop();
    setOver(false);
    void drag.commit(moving, "beforeCardId" in position ? { statusId, beforeCardId: position.beforeCardId } : "beforeTaskId" in position ? { statusId, beforeTaskId: position.beforeTaskId } : { statusId, beforeNoteId: position.beforeNoteId });
  }
  const visiblePreview = mixedOrder ? drag?.insertion?.statusId === statusId : over;
  return <section aria-label={label} className={`kanban-column note-drop-column${allowed && visiblePreview ? " note-drop-column-over" : ""}`}
    onDragOver={preview}
    onDragLeave={event => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (!event.relatedTarget && event.clientX >= rect.left && event.clientX < rect.right && event.clientY >= rect.top && event.clientY < rect.bottom) return;
      clearInsertion();
    }}
    onDrop={drop}>
    {children}
    {/* Keep the native drop target stable while the insertion space moves cards. */}
    <div className="board-drop-surface" data-board-drop-surface hidden={!mixedOrder || !allowed} aria-hidden="true" />
    <div ref={marker} className="note-drop-marker" hidden={mixedOrder || !allowed || !over} aria-hidden="true">
      <span>{t("notes.dropHere", { column: label ?? "" })}</span>
    </div>
  </section>;
}
