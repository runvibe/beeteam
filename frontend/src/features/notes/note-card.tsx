import { ArrowDown, ArrowUp, FileText } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { v7 } from "uuid";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { CardExcerpt } from "@/components/card-excerpt";
import { useApi } from "@/api/context";
import type { MoveNote, NoteSummary } from "@/api/notes";
import { ApiError } from "@/api/types";
import { useLocale, t as tr } from "@/i18n";
import { openCardBody, openCardLink } from "@/routing/card-navigation";
import { destination } from "@/routing/location";
import { invalidateNoteLists } from "./note-queries";
import { noteDraftStore } from "./note-draft-store";
import type { NoteDraftStore } from "./note-save-controller";
import { loadCardMove, persistCardMove, type CardMove } from "./note-card-move";
import { noteDragPreview } from "./note-drag-preview";
import { useNoteDrag } from "./note-board-drag";
import "./note-card.css";

type Column = { id: string; name: string; archivedAt?: string | null };
const activeMoves = new Set<string>();
export function NoteCard({
  note,
  readOnly = false,
  mixedOrder = false,
  previousNoteId,
  nextNoteId,
  afterNextNoteId,
  canAppend = false,
  draftStore = noteDraftStore,
}: {
  note: NoteSummary;
  columns?: readonly Column[];
  previousNoteId?: string;
  nextNoteId?: string;
  afterNextNoteId?: string;
  canAppend?: boolean;
  readOnly?: boolean;
  mixedOrder?: boolean;
  draftStore?: NoteDraftStore;
}) {
  const drag = useNoteDrag();
  const clearPreview = useRef<(() => void) | null>(null);
  useEffect(() => () => clearPreview.current?.(), []);
  const language = useLocale();
  const api = useApi().notes;
  const client = useQueryClient();
  const [pending, setPending] = useState<CardMove | null>(null);
  const loaded = useRef(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const href = destination(`/notes/${encodeURIComponent(note.id)}`);
  const movable = api && !readOnly && !note.archivedAt;
  const updated = new Date(note.updatedAt);
  useEffect(() => {
    if (!movable || loaded.current) return;
    let active = true;
    void loadCardMove(draftStore, note)
      .then((found) => {
        if (active) {
          loaded.current = true;
          setPending(found);
        }
      })
      .catch(() => {
        if (active) setError(tr("notes.storageUnavailable"));
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [movable, draftStore, note]);

  const move = async (payload: MoveNote) => {
    if (!api || activeMoves.has(note.id)) return;
    activeMoves.add(note.id);
    setBusy(true);
    setError(null);
    let request = pending;
    try {
      request ??= await loadCardMove(draftStore, note);
      request ??= {
        operation: "move",
        noteId: note.id,
        payload,
        key: v7(),
        expectedVersion: note.version,
        revision: 0,
      };
      await persistCardMove(draftStore, note, request);
      setPending(request);
    } catch {
      setError(tr("notes.storageUnavailable"));
      setBusy(false);
      activeMoves.delete(note.id);
      return;
    }
    try {
      await api.move(
        note.id,
        request.payload,
        request.expectedVersion,
        request.key,
      );
      await draftStore.remove(note.id);
      setPending(null);
      await invalidateNoteLists(client, note.boardId, note.id);
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        cause.status >= 400 &&
        cause.status < 500 &&
        ![408, 425, 429].includes(cause.status)
      ) {
        await draftStore.remove(note.id).catch(() => {});
        setPending(null);
        if (cause.status === 412 || cause.status === 404)
          await invalidateNoteLists(client, note.boardId, note.id);
      }
      setError(
        cause instanceof Error ? cause.message : tr("notes.savePhase.error"),
      );
    } finally {
      activeMoves.delete(note.id);
      setBusy(false);
    }
  };

  return (
    <Card
      role="article"
      className={`task-card note-card${drag?.dragged?.id === note.id ? " note-card-origin" : ""}`}
      aria-busy={busy}
      data-task-id={note.id}
      data-note-id={note.id}
      draggable={!!drag && !!movable && !checking && !busy && !pending && !drag.moving}
      onDragStart={event => {
        if (!drag || !movable || checking || busy || pending || (event.target as Element).closest("button, select")) { event.preventDefault(); return; }
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", note.id);
        clearPreview.current?.();
        clearPreview.current = noteDragPreview(event.currentTarget, event.dataTransfer, event.clientX, event.clientY);
        drag.setDragged({ id: note.id, boardId: note.boardId, height: event.currentTarget.getBoundingClientRect().height, move });
      }}
      onDragEnd={() => { clearPreview.current?.(); drag?.setDragged(null); }}
      onClick={(event) => openCardBody(event, href)}
    >
      {drag?.dragged?.id === note.id && <span className="note-origin-label">{tr("notes.dragOrigin")}</span>}
      <a
        className="task-card-main note-card-main"
        href={href}
        draggable={!!drag && !!movable && !checking && !busy && !pending && !drag.moving}
        onClick={openCardLink}
      >
        <CardHeader className="note-card-header">
        <FileText
          size={17}
          className="note-card-icon"
          aria-label={tr("notes.note")}
        />
        <CardTitle className="note-card-title">{note.title}</CardTitle>
        </CardHeader>
        <CardContent><CardExcerpt text={note.excerpt || ""} /></CardContent>
      </a>
      <CardFooter className="note-card-meta">
        {!Number.isNaN(updated.valueOf()) && (
          <time dateTime={note.updatedAt}>
            {new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(
              updated,
            )}
          </time>
        )}
        {movable && (
          <div className="note-card-actions">
            {previousNoteId && (
              <button
                type="button"
                title={tr("notes.moveUp")}
                aria-label={tr("notes.moveUp")}
                disabled={checking || busy || !!pending}
                onClick={() =>
                  void move({
                    statusId: note.statusId,
                    ...(mixedOrder ? { beforeCardId: previousNoteId } : { beforeNoteId: previousNoteId }),
                  })
                }
              >
                <ArrowUp size={15} />
              </button>
            )}
            {nextNoteId && (afterNextNoteId || canAppend) && (
              <button
                type="button"
                title={tr("notes.moveDown")}
                aria-label={tr("notes.moveDown")}
                disabled={checking || busy || !!pending}
                onClick={() =>
                  void move({
                    statusId: note.statusId,
                    ...(mixedOrder ? { beforeCardId: afterNextNoteId ?? null } : { beforeNoteId: afterNextNoteId ?? null }),
                  })
                }
              >
                <ArrowDown size={15} />
              </button>
            )}
          </div>
        )}
      </CardFooter>
      {error && (
        <p className="note-card-error" role="alert">
          {error}
        </p>
      )}
      {movable && pending && !busy && (
        <button type="button" onClick={() => void move(pending.payload)}>
          {tr("notes.retry")}
        </button>
      )}
    </Card>
  );
}
