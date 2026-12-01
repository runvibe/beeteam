import { createContext, useContext, useState, type DragEvent, type ReactNode } from "react";
import type { MoveNote } from "@/api/notes";

type DraggedNote = { id: string; boardId: string; move(payload: MoveNote): Promise<void> };
const Context = createContext<{ dragged: DraggedNote | null; setDragged(value: DraggedNote | null): void } | null>(null);
export function NoteDragProvider({ children }: { children: ReactNode }) {
  const [dragged, setDragged] = useState<DraggedNote | null>(null);
  return <Context.Provider value={{ dragged, setDragged }}>{children}</Context.Provider>;
}
export const useNoteDrag = () => useContext(Context);
export function NoteDropColumn({ boardId, statusId, disabled, label, children }: { boardId: string; statusId: string; disabled: boolean; label?: string; children: ReactNode }) {
  const drag = useNoteDrag();
  const [over, setOver] = useState(false);
  const allowed = !disabled && drag?.dragged?.boardId === boardId;
  function drop(event: DragEvent<HTMLElement>) {
    if (!allowed || !drag?.dragged) return;
    event.preventDefault();
    const target = (event.target as Element).closest<HTMLElement>("[data-note-id]");
    const beforeNoteId = target?.dataset.noteId ?? null;
    const moving = drag.dragged;
    drag.setDragged(null);
    setOver(false);
    if (beforeNoteId !== moving.id) void moving.move({ statusId, beforeNoteId });
  }
  return <section aria-label={label} className={`kanban-column note-drop-column${allowed && over ? " note-drop-column-over" : ""}`}
    onDragOver={event => { if (allowed) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setOver(true); } }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
    onDrop={drop}>{children}</section>;
}
