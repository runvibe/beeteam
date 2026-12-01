import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  CircleAlert,
  Clock3,
  LoaderCircle,
  WifiOff,
} from "lucide-react";
import { v7, validate, version } from "uuid";
import { apiInfoKey } from "@/api/compatibility";
import { useApi } from "@/api/context";
import type { NotesApi } from "@/api/notes";
import { ApiError, type Board, type Status } from "@/api/types";
import { useLocale, t as tr } from "@/i18n";
import { openCardLink } from "@/routing/card-navigation";
import { useDraftOwnership } from "@/state/draft-ownership";
import {
  currentUrl,
  navigate,
  navigationHref,
  replaceCanonicalUrl,
  safeOrigin,
} from "@/routing/location";
import { NoteRecovery } from "./note-conflict";
import { noteDraftStore, type NoteDraftList } from "./note-draft-store";
import { NoteEditor, type NoteEditorMode } from "./note-editor";
import { useNoteNavigationGuard } from "./note-navigation-guard";
import { invalidateNoteLists } from "./note-queries";
import {
  sendNoteMutation,
  type NoteDraft,
  type NoteSaveController,
  type NoteSaveSnapshot,
} from "./note-save-controller";
import { useNoteController } from "./use-note-controller";
import "./notes.css";

export type NotePageProps = {
  noteId?: string;
  boardId?: string;
  statusId?: string;
  draftId?: string;
  draftStore?: NoteDraftList;
};
const validDraftId = (id: string | undefined): id is string =>
  !!id && validate(id) && version(id) === 7;
const draftQuery = (id: string) => ["note-draft", id] as const;
const noteQuery = (id: string | undefined) => ["note", id] as const;

export function NotePage(props: NotePageProps) {
  useLocale();
  const api = useApi();
  const info = useQuery({
    queryKey: apiInfoKey,
    queryFn: ({ signal }) => api.info(signal),
    enabled: typeof api.info === "function",
    staleTime: Infinity,
  });
  if (
    !api.notes ||
    (info.data && !info.data.capabilities.includes("boards.notes")) ||
    (info.error instanceof ApiError && info.error.status === 404)
  )
    return (
      <main className="note-page">
        <p role="status">{tr("notes.unavailable")}</p>
      </main>
    );
  return <ConnectedNotePage {...props} notes={api.notes} />;
}

function ConnectedNotePage({
  notes,
  noteId,
  boardId,
  statusId,
  draftId,
  draftStore = noteDraftStore,
}: NotePageProps & { notes: NotesApi }) {
  const api = useApi();
  const [identity] = useState(() => (validDraftId(draftId) ? draftId : v7()));
  const startingPath = useRef(currentUrl());
  const activeController = useRef<NoteSaveController>(null);
  const ownership = useDraftOwnership(
    "note",
    identity,
    () => activeController.current?.quiesce() ?? Promise.resolve(),
  );
  const stored = useQuery({
    queryKey: draftQuery(identity),
    queryFn: () => draftStore.load(identity),
    enabled: validDraftId(draftId) && ownership.status === "owner",
    meta: { scope: "public" },
    staleTime: 0,
    refetchOnMount: "always",
  });
  const draft = stored.data;
  const noteIdentity = noteId ?? draft?.noteId;
  const remote = useQuery({
    queryKey: noteQuery(noteIdentity),
    enabled: !!noteIdentity,
    queryFn: ({ signal }) => notes.get(noteIdentity!, signal),
  });
  const effectiveBoardId =
    remote.data?.boardId ?? boardId ?? draft?.boardId ?? "";
  const board = useQuery({
    queryKey: ["boards", effectiveBoardId],
    queryFn: () => api.get("boards", effectiveBoardId),
    enabled: !!effectiveBoardId,
  });
  const columns = useQuery({
    queryKey: [
      "statuses",
      effectiveBoardId,
      { limit: 100, sortBy: "position" },
    ],
    queryFn: ({ signal }) =>
      api.list(
        "statuses",
        effectiveBoardId,
        { limit: 100, sortBy: "position" },
        signal,
      ),
    enabled: !!effectiveBoardId,
  });
  const columnList = columns.data?.items ?? [];
  const status =
    columnList.find((column) => column.id === statusId)?.id ??
    columnList[0]?.id ??
    "";
  const startingNew = !noteIdentity;
  const ready =
    ownership.status === "owner" &&
    (!validDraftId(draftId) || (!stored.isPending && !stored.isFetching)) &&
    (!noteIdentity || !remote.isPending) &&
    (!startingNew || !effectiveBoardId || !columns.isPending);
  const controller = useNoteController(
    notes,
    ready
      ? {
          initial: remote.data ?? null,
          initialError: remote.error,
          noteId: noteIdentity,
          boardId: effectiveBoardId,
          statusId: status,
          draftId: identity,
          untitled: tr("notes.untitled"),
          store: draftStore,
          send: (mutation) => sendNoteMutation(notes, mutation),
          get: notes.get,
        }
      : null,
    identity,
  );

  activeController.current = controller;

  useEffect(() => {
    if (controller) controller.receiveRemote(remote.data, remote.error);
  }, [controller, remote.data, remote.error]);

  // Derive the canonical draft route before the editor can accept edits.
  useEffect(() => {
    if (
      validDraftId(draftId) ||
      (!noteId && !boardId) ||
      currentUrl() !== startingPath.current
    )
      return;
    setDraftIdentity(identity);
  }, [identity, draftId, noteId, boardId]);

  if (ownership.status === "other" || ownership.status === "unavailable")
    return (
      <main className="note-page">
        <p role="status">
          {tr(
            ownership.status === "other"
              ? "notes.draftOwned"
              : "notes.draftOwnershipUnavailable",
          )}
        </p>
        <div className="note-page-actions">
          <button type="button" onClick={ownership.retry}>
            {tr("notes.retry")}
          </button>
        </div>
      </main>
    );
  if (!controller)
    return (
      <main className="note-page">
        <p role="status">{tr("notes.loading")}</p>
      </main>
    );
  return (
    <NoteDocument
      controller={controller}
      board={board.data}
      boardId={effectiveBoardId}
      columns={columnList}
      boardError={!!board.error}
      columnsKnown={columns.isSuccess}
      draftStore={draftStore}
      identity={identity}
      routeNoteId={noteId}
      incomingDraft={draft}
    />
  );
}

function setDraftIdentity(id: string) {
  const [path, search] = currentUrl().split("?");
  const params = new URLSearchParams(search);
  params.set("draftId", id);
  replaceCanonicalUrl(`${path}?${params}`);
}

function NoteDocument({
  controller,
  board,
  boardId,
  columns,
  boardError,
  columnsKnown,
  draftStore,
  identity,
  routeNoteId,
  incomingDraft,
}: {
  controller: NoteSaveController;
  board?: Board;
  boardId: string;
  columns: Status[];
  boardError: boolean;
  columnsKnown: boolean;
  draftStore: NoteDraftList;
  identity: string;
  routeNoteId?: string;
  incomingDraft?: NoteDraft | null;
}) {
  const client = useQueryClient();
  const saved = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const { note, buffer, phase } = saved;
  const [mode, setMode] = useState<NoteEditorMode>("visual");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [targetColumn, setTargetColumn] = useState("");
  const [busy, setBusy] = useState(false);
  const guarded = useNoteNavigationGuard(controller);
  const lastVersion = useRef(note?.version);
  const from = safeOrigin(new URLSearchParams(location.search).get("from"));
  const boardPath = boardId
    ? `/boards/${encodeURIComponent(boardId)}`
    : "/boards";
  const boardBack =
    from?.startsWith("/boards/") && !from.split("?")[0].includes("/notes/")
      ? from
      : boardPath;
  const archivedBoard = !!board?.archivedAt;
  const disconnected = !board && (phase === "offline" || !!incomingDraft);
  const canMutate = (!boardError && !!board && !archivedBoard) || disconnected;
  const noteArchived = !!note?.archivedAt;
  const missing = phase === "missing";
  const conflicted = phase === "conflict";
  const readOnly =
    !canMutate ||
    noteArchived ||
    missing ||
    (conflicted && !saved.reviewing) ||
    saved.pending?.operation === "delete" ||
    busy;
  const currentColumn = columns.find((column) => column.id === buffer.statusId);
  const restoreTarget =
    columns.find((column) => column.id === targetColumn)?.id ?? "";
  const go = () => navigate(boardBack);
  const update = (next: Partial<NoteSaveSnapshot["buffer"]>) =>
    controller.edit(next);

  useEffect(() => {
    if (!note) return;
    if (lastVersion.current !== note.version) {
      lastVersion.current = note.version;
      if (!note.deletedAt) client.setQueryData(noteQuery(note.id), note);
      invalidateNoteLists(client, note.boardId, note.id);
    }
    if (!routeNoteId && !note.deletedAt) {
      const params = new URLSearchParams(location.search);
      params.delete("statusId");
      params.set("draftId", identity);
      replaceCanonicalUrl(`/notes/${encodeURIComponent(note.id)}?${params}`);
    }
  }, [note, client, identity, routeNoteId]);

  useEffect(() => {
    const save = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "s" &&
        !event.isComposing &&
        (controller.getSnapshot().pending ||
          (canMutate && !noteArchived && !missing && !conflicted))
      ) {
        event.preventDefault();
        void controller.flush();
      }
    };
    const reconnect = () => {
      if (controller.getSnapshot().pending) void controller.retryPending();
    };
    window.addEventListener("keydown", save);
    window.addEventListener("online", reconnect);
    return () => {
      window.removeEventListener("keydown", save);
      window.removeEventListener("online", reconnect);
    };
  }, [controller, canMutate, noteArchived, missing, conflicted]);

  const lifecycle = async (
    action: Parameters<NoteSaveController["lifecycle"]>[0],
  ) => {
    if (busy || !board || archivedBoard) return;
    setBusy(true);
    try {
      const applied = await controller.lifecycle(action);
      if (applied && action.operation === "delete") go();
      if (applied) setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  };
  const saveText =
    phase === "offline" && saved.durable
      ? tr("notes.offlineDraft")
      : tr(`notes.savePhase.${phase}`);
  const StateIcon =
    phase === "saved"
      ? Check
      : phase === "saving"
        ? LoaderCircle
        : phase === "offline"
          ? WifiOff
          : phase === "error" || conflicted || missing
            ? CircleAlert
            : Clock3;

  return (
    <main className="note-page">
      <a
        href={navigationHref(boardBack)}
        className="note-back"
        onClick={openCardLink}
      >
        <ArrowLeft size={16} />
        {tr("notes.back")}
      </a>
      <header className="note-header">
        <input
          className="note-title"
          aria-label={tr("notes.title")}
          placeholder={tr(note ? "notes.untitled" : "notes.newNote")}
          value={buffer.title}
          readOnly={readOnly}
          aria-invalid={saved.validation === "titleLimit"}
          onChange={(event) => update({ title: event.target.value })}
          onCompositionStart={() => controller.setComposing(true)}
          onCompositionEnd={() => controller.setComposing(false)}
          onBlur={() => controller.setComposing(false)}
        />
        <div className="note-page-meta">
          <div className="note-page-actions">
            {readOnly ||
            !columns.length ||
            saved.pending?.operation === "create" ? (
              currentColumn && (
                <span className="note-label">
                  {tr("notes.status")} · {currentColumn.name}
                </span>
              )
            ) : (
              <label className="note-label">
                {tr("notes.status")}
                <select
                  value={buffer.statusId}
                  disabled={
                    busy ||
                    !!saved.pending ||
                    (!!note && saved.requiresExplicitSave)
                  }
                  onChange={(event) => {
                    const statusId = event.target.value;
                    if (note)
                      void lifecycle({
                        operation: "move",
                        payload: { statusId },
                      });
                    else update({ statusId });
                  }}
                >
                  {!currentColumn && (
                    <option disabled value={buffer.statusId}>
                      {tr("notes.status")}
                    </option>
                  )}
                  {columns.map((column) => (
                    <option key={column.id} value={column.id}>
                      {column.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {noteArchived && !archivedBoard && !!board && !currentColumn && (
              <label className="note-label">
                {tr("notes.restoreColumn")}
                <select
                  value={restoreTarget}
                  onChange={(event) => setTargetColumn(event.target.value)}
                >
                  <option value="" disabled>
                    {tr("notes.status")}
                  </option>
                  {columns.map((column) => (
                    <option key={column.id} value={column.id}>
                      {column.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="note-page-actions">
            <span className="note-save-state" role="status">
              <StateIcon
                size={15}
                className={phase === "saving" ? "animate-spin" : undefined}
              />
              {saveText}
            </span>
            {(saved.pending ||
              (canMutate && !missing && !conflicted && !noteArchived)) && (
              <button
                type="button"
                className="note-primary"
                disabled={
                  phase === "saving" ||
                  busy ||
                  (!saved.dirty && !saved.pending) ||
                  (!saved.pending && (!!saved.validation || !buffer.statusId))
                }
                onClick={() => void controller.flush()}
              >
                {tr(
                  saved.pending && phase !== "saving"
                    ? "notes.retry"
                    : "notes.save",
                )}
              </button>
            )}
            {note &&
              !!board &&
              !archivedBoard &&
              !missing &&
              !conflicted &&
              !saved.pending &&
              !saved.requiresExplicitSave && (
                <>
                  {noteArchived ? (
                    <button
                      type="button"
                      disabled={
                        busy ||
                        (!currentColumn && !restoreTarget) ||
                        phase === "saving"
                      }
                      onClick={() =>
                        void lifecycle({
                          operation: "archive",
                          payload: {
                            archived: false,
                            ...(currentColumn
                              ? {}
                              : { restoreStatusId: restoreTarget }),
                          },
                        })
                      }
                    >
                      {tr("notes.restore")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || phase === "saving"}
                      onClick={() =>
                        void lifecycle({
                          operation: "archive",
                          payload: { archived: true },
                        })
                      }
                    >
                      {tr("notes.archive")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="note-destructive"
                    disabled={busy || phase === "saving"}
                    onClick={() => setConfirmDelete(true)}
                  >
                    {tr("notes.delete")}
                  </button>
                </>
              )}
          </div>
        </div>
      </header>
      {archivedBoard && <p role="status">{tr("notes.boardArchived")}</p>}
      {noteArchived && <p role="status">{tr("notes.noteArchived")}</p>}
      {!note && columnsKnown && !columns.length && (
        <p role="status">{tr("notes.noColumns")}</p>
      )}
      {boardError && !disconnected && !missing && (
        <p role="alert">{tr("notes.boardUnavailable")}</p>
      )}
      {missing && <p role="status">{tr("notes.notFound")}</p>}
      {saved.validation && (
        <p className="note-field-error" role="alert">
          {tr(`notes.${saved.validation}`)}
        </p>
      )}
      {saved.requiresExplicitSave &&
        !saved.pending &&
        !conflicted &&
        !missing && (
          <p className="note-editor-notice" role="status">
            {tr("notes.reviewRestoredDraft")}
          </p>
        )}
      {saved.discardFailed && (
        <p className="note-field-error" role="alert">
          {tr("notes.discardFailed")}
        </p>
      )}
      {saved.storageUnavailable && (
        <p className="note-field-error" role="alert">
          {tr("notes.storageUnavailable")}
        </p>
      )}
      {incomingDraft &&
        saved.dirty &&
        saved.durable &&
        !window.__BEE_LOCAL_DRAFT_SCOPE__ && (
          <p className="note-editor-notice">{tr("notes.limitedStorage")}</p>
        )}
      {saved.error && !missing && (
        <p className="note-field-error" role="alert">
          {saved.error}
        </p>
      )}
      {confirmDelete && (
        <section className="note-recovery">
          <h2>{tr("notes.confirmDelete")}</h2>
          <p>{tr("notes.confirmDeleteDetails")}</p>
          <div className="note-page-actions">
            <button type="button" onClick={() => setConfirmDelete(false)}>
              {tr("notes.cancel")}
            </button>
            <button
              type="button"
              className="note-destructive"
              disabled={busy}
              onClick={() => void lifecycle({ operation: "delete" })}
            >
              {tr("notes.delete")}
            </button>
          </div>
        </section>
      )}
      {guarded.pending && (
        <section className="note-recovery">
          <h2>{tr("notes.leaveTitle")}</h2>
          <p>{tr("notes.leaveDescription")}</p>
          <div className="note-page-actions">
            <button type="button" onClick={guarded.stay}>
              {tr("notes.stay")}
            </button>
            <button
              type="button"
              className="note-primary"
              disabled={
                !canMutate || missing || conflicted || !!saved.validation
              }
              onClick={() => void guarded.leave("save")}
            >
              {tr("notes.saveAndLeave")}
            </button>
            <button
              type="button"
              disabled={!saved.durable}
              onClick={() => void guarded.leave("keep")}
            >
              {tr("notes.leaveWithDraft")}
            </button>
            <button
              type="button"
              disabled={!!saved.pending && !saved.durable}
              onClick={() => void guarded.leave("discard")}
            >
              {tr("notes.discard")}
            </button>
          </div>
        </section>
      )}
      {(conflicted || missing) && (
        <NoteRecovery
          controller={controller}
          saved={saved}
          readOnly={!canMutate || noteArchived}
        />
      )}
      {(!missing || saved.dirty) && (note || canMutate || saved.dirty) && (
        <NoteEditor
          value={buffer.content}
          mode={mode}
          onModeChange={setMode}
          readOnly={readOnly}
          onChange={(content, change) => {
            if (change.composing) controller.setComposing(true);
            update({ content });
          }}
          onComposition={(active) => controller.setComposing(active)}
        />
      )}
      {boardId && (
        <AvailableDrafts
          store={draftStore}
          boardId={boardId}
          noteId={note?.id ?? routeNoteId}
          identity={identity}
        />
      )}
    </main>
  );
}

function AvailableDrafts({
  store,
  boardId,
  noteId,
  identity,
}: {
  store: NoteDraftList;
  boardId: string;
  noteId?: string;
  identity: string;
}) {
  const query = useQuery({
    queryKey: ["note-local-drafts", boardId, noteId, identity],
    queryFn: () => store.list(),
  });
  const matches =
    query.data?.filter(
      (draft) =>
        draft.id !== identity &&
        validDraftId(draft.id) &&
        draft.workflow === "note" &&
        !draft.corrupt &&
        draft.boardId === boardId &&
        draft.noteId === noteId &&
        !draft.operationOnly,
    ) ?? [];
  const unreadable = query.data?.some(
    (draft) => draft.id !== identity && draft.corrupt,
  );
  if (!matches.length && !unreadable) return null;
  return (
    <aside className="note-local-list" aria-label={tr("notes.recoverDrafts")}>
      <h2>{tr("notes.recoverDrafts")}</h2>
      {unreadable && <p role="status">{tr("drafts.corruptDrafts")}</p>}
      {matches.map(({ id, title }) => {
        const path = noteId
          ? `/notes/${encodeURIComponent(noteId)}`
          : `/boards/${encodeURIComponent(boardId)}/notes/new`;
        return (
          <a
            key={id}
            href={navigationHref(`${path}?draftId=${encodeURIComponent(id)}`)}
            onClick={openCardLink}
          >
            {tr("notes.recoverDraft")} · {title.trim() || tr("notes.untitled")}
          </a>
        );
      })}
    </aside>
  );
}

export default NotePage;
