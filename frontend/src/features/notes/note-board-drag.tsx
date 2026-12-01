import { createContext, useContext, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import type { MoveNote } from "@/api/notes";
import { t } from "@/i18n";

type DraggedNote = { kind?: "note"; id: string; boardId: string; move(payload: MoveNote): Promise<void> };
type DraggedTask = { kind: "task"; id: string; boardId: string; parentId: string | null; move(payload: { statusId: string; beforeTaskId: string | null }): Promise<void> };
type DraggedCard = DraggedNote | DraggedTask;
type MoveCard = MoveNote | { statusId: string; beforeTaskId: string | null };
const Context = createContext<{ dragged: DraggedCard | null; setDragged(value: DraggedCard | null): void; moving: boolean; commit(note: DraggedCard, payload: MoveCard): Promise<void> } | null>(null);
export function NoteDragProvider({ children }: { children: ReactNode }) {
  const [dragged, setDragged] = useState<DraggedCard | null>(null);
  const [moving, setMoving] = useState(false);
  async function commit(note: DraggedCard, payload: MoveCard) {
    setMoving(true);
    setDragged(null);
    try { if (note.kind === "task" && "beforeTaskId" in payload) await note.move(payload);
      else if (note.kind !== "task" && !("beforeTaskId" in payload)) await note.move(payload); } finally { setMoving(false); }
  }
  return <Context.Provider value={{ dragged, setDragged, moving, commit }}>{children}</Context.Provider>;
}
export const useNoteDrag = () => useContext(Context);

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

export function NoteDropColumn({ boardId, statusId, disabled, label, canAppend = true, canAppendTasks = true, children }: {
  boardId: string; statusId: string; disabled: boolean; label?: string; canAppend?: boolean; canAppendTasks?: boolean; children: ReactNode;
}) {
  const drag = useNoteDrag();
  const marker = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  useEffect(() => { if (!drag?.dragged) setOver(false); }, [drag?.dragged]);
  const allowed = !disabled && !drag?.moving && drag?.dragged?.boardId === boardId;
  function locate(column: HTMLElement, y: number) {
    const card = drag!.dragged!;
    return card.kind === "task"
      ? taskDropPosition(column, y, card.id, card.parentId, canAppendTasks)
      : noteDropPosition(column, y, card.id, canAppend);
  }
  function preview(event: DragEvent<HTMLElement>) {
    if (!allowed || !drag?.dragged) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const position = locate(event.currentTarget, event.clientY);
    if (!position.valid) { setOver(false); event.dataTransfer.dropEffect = "none"; return; }
    if (marker.current) marker.current.style.transform = `translateY(${position.top}px)`;
    setOver(true);
  }
  function drop(event: DragEvent<HTMLElement>) {
    if (!allowed || !drag?.dragged) return;
    event.preventDefault();
    const position = locate(event.currentTarget, event.clientY);
    if (!position.valid) { setOver(false); return; }
    const moving = drag.dragged;
    setOver(false);
    void drag.commit(moving, "beforeTaskId" in position ? { statusId, beforeTaskId: position.beforeTaskId } : { statusId, beforeNoteId: position.beforeNoteId });
  }
  return <section aria-label={label} className={`kanban-column note-drop-column${allowed && over ? " note-drop-column-over" : ""}`}
    onDragOver={preview}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
    onDrop={drop}>
    {children}
    <div ref={marker} className="note-drop-marker" hidden={!allowed || !over} aria-hidden="true">
      <span>{t("notes.dropHere", { column: label ?? "" })}</span>
    </div>
  </section>;
}
