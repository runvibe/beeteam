import { v7 } from "uuid";
import { ApiError } from "@/api/types";
import type {
  ArchiveNote,
  CreateNote,
  MoveNote,
  Note,
  NotesApi,
} from "@/api/notes";

export type NoteBuffer = { title: string; content: string; statusId: string };
type NoteWrite =
  | { operation: "create"; boardId: string; payload: CreateNote }
  | {
      operation: "update";
      noteId: string;
      expectedVersion: number;
      payload: Pick<NoteBuffer, "title" | "content">;
    }
  | {
      operation: "move";
      noteId: string;
      expectedVersion: number;
      payload: MoveNote;
    }
  | {
      operation: "archive";
      noteId: string;
      expectedVersion: number;
      payload: ArchiveNote;
    }
  | {
      operation: "delete";
      noteId: string;
      expectedVersion: number;
      payload?: undefined;
    };
export type NoteMutation = NoteWrite & { key: string; revision: number };
export type NoteDraft = {
  noteId?: string;
  boardId: string;
  baseVersion?: number;
  baseUpdatedAt?: string;
  revision: number;
  buffer: NoteBuffer;
  pending?: NoteMutation;
  requiresReview?: boolean;
  operationOnly?: boolean;
  creationReceipt?: true;
  draftUpdatedAt?: number;
};
export interface NoteDraftStore {
  load(id: string): Promise<NoteDraft | null>;
  save(id: string, draft: NoteDraft): Promise<void>;
  remove(id: string): Promise<void>;
}

export type NoteSavePhase =
  "unsaved" | "saving" | "saved" | "offline" | "error" | "conflict" | "missing";
export type NoteSaveSnapshot = {
  note: Note | null;
  buffer: NoteBuffer;
  phase: NoteSavePhase;
  dirty: boolean;
  durable: boolean;
  storageUnavailable: boolean;
  discardFailed: boolean;
  requiresExplicitSave: boolean;
  pending: NoteMutation | null;
  server: Note | null;
  reviewing: boolean;
  error: string | null;
  validation: ReturnType<typeof noteValidation>;
};
export type NoteControllerOptions = {
  initial: Note | null;
  initialError?: unknown;
  noteId?: string;
  boardId: string;
  statusId: string;
  draftId: string;
  untitled: string;
  store: NoteDraftStore;
  send(mutation: NoteMutation): Promise<Note>;
  get(id: string): Promise<Note>;
  key?: () => string;
};

const bufferOf = ({ title, content, statusId }: NoteBuffer): NoteBuffer => ({
  title,
  content,
  statusId,
});
const equal = (left: NoteBuffer, right: NoteBuffer) =>
  left.title === right.title &&
  left.content === right.content &&
  left.statusId === right.statusId;
const isEmpty = ({ title, content }: NoteBuffer) =>
  !title.trim() && !content.trim();

export function noteValidation({
  title,
  content,
}: Pick<NoteBuffer, "title" | "content">) {
  if (title.includes("\u0000") || content.includes("\u0000"))
    return "nullCharacter";
  if ([...title.trim()].length > 256) return "titleLimit";
  if (new TextEncoder().encode(content).length > 262144) return "contentLimit";
  return null;
}

export function sendNoteMutation(api: NotesApi, mutation: NoteMutation) {
  switch (mutation.operation) {
    case "create":
      return api.create(mutation.boardId, mutation.payload, mutation.key);
    case "update":
      return api.update(
        mutation.noteId,
        mutation.payload,
        mutation.expectedVersion,
        mutation.key,
      );
    case "move":
      return api.move(
        mutation.noteId,
        mutation.payload,
        mutation.expectedVersion,
        mutation.key,
      );
    case "archive":
      return api.archive(
        mutation.noteId,
        mutation.payload,
        mutation.expectedVersion,
        mutation.key,
      );
    case "delete":
      return api.delete(
        mutation.noteId,
        mutation.expectedVersion,
        mutation.key,
      );
  }
}

export type NoteSaveController = Awaited<
  ReturnType<typeof createNoteSaveController>
>;

export async function createNoteSaveController(options: NoteControllerOptions) {
  const { store, draftId } = options;
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = 0;
  let composing = false;
  let disposed = false;
  let suspended = false;
  let writes = Promise.resolve();
  let inFlight: Promise<void> | null = null;
  let lifecycleRunning = false;
  let storeGeneration = 0;
  let storedDraft: NoteDraft | null = null;
  let storageKnown = false;
  let discarding = false;
  let discardFailed = false;
  let requiresExplicitSave = false;
  let revision = 0;
  let note = options.initial;
  let baseVersion = note?.version;
  let baseUpdatedAt = note?.updatedAt;
  let noteId = note?.id ?? options.noteId;
  const empty = { title: "", content: "", statusId: options.statusId };
  let buffer = note ? bufferOf(note) : empty;
  let dirty = false;
  let durable = true;
  let storageUnavailable = false;
  let phase: NoteSavePhase = note ? "saved" : "unsaved";
  let error: string | null = null;
  let pending: NoteMutation | null = null;
  let server: Note | null = null;
  let reviewing = false;
  let createdHere = false;

  const errorStatus = (value: unknown) =>
    value instanceof ApiError ? value.status : undefined;
  try {
    const draft = await store.load(draftId);
    storageKnown = true;
    if (
      draft &&
      (!options.boardId || draft.boardId === options.boardId) &&
      (!options.noteId ||
        draft.noteId === options.noteId ||
        (draft.pending?.operation === "create" && !draft.noteId))
    ) {
      createdHere = draft.creationReceipt === true;
      const receiptOnly = createdHere && draft.operationOnly && !draft.pending;
      if (!receiptOnly) buffer = draft.buffer;
      revision = draft.revision;
      pending = draft.pending ?? null;
      storedDraft = draft;
      if (!receiptOnly || !note) {
        baseVersion = draft.baseVersion;
        baseUpdatedAt = draft.baseUpdatedAt;
      }
      noteId = draft.noteId ?? noteId;
      dirty = !receiptOnly;
      requiresExplicitSave = dirty && !pending;
      if (pending) phase = "offline";
      else if (errorStatus(options.initialError) === 404 || note?.deletedAt)
        phase = "missing";
      else if (receiptOnly) phase = note ? "saved" : "error";
      else if (
        draft.requiresReview ||
        (note &&
          (note.version !== baseVersion ||
            (baseUpdatedAt !== undefined && note.updatedAt !== baseUpdatedAt) ||
            note.archivedAt))
      ) {
        phase = "conflict";
        server = note;
      } else if (options.initialError && noteId) phase = "offline";
      else if (!options.noteId && noteId) phase = "offline";
      else phase = "unsaved";
    } else if (options.initialError) {
      phase = errorStatus(options.initialError) === 404 ? "missing" : "error";
      error =
        options.initialError instanceof Error
          ? options.initialError.message
          : null;
    }
  } catch {
    storageUnavailable = true;
  }

  let snapshot: NoteSaveSnapshot;
  function publish() {
    snapshot = {
      note,
      buffer,
      phase,
      dirty,
      durable,
      storageUnavailable,
      discardFailed,
      requiresExplicitSave,
      pending,
      server,
      reviewing,
      error,
      validation: noteValidation(buffer),
    };
    listeners.forEach((listener) => listener());
  }
  publish();

  function draftRecord(operationOnly: boolean): NoteDraft {
    return {
      noteId,
      boardId: note?.boardId ?? options.boardId,
      baseVersion,
      baseUpdatedAt,
      revision,
      buffer: operationOnly ? { title: "", content: "", statusId: "" } : buffer,
      creationReceipt: createdHere || undefined,
      operationOnly: operationOnly || undefined,
      pending: operationOnly ? undefined : (pending ?? undefined),
      requiresReview: phase === "conflict" || undefined,
      draftUpdatedAt: Date.now(),
    };
  }

  async function writeDraft(next: NoteDraft | null) {
    if (next) await store.save(draftId, next);
    else await store.remove(draftId);
    storedDraft = next;
    storageKnown = true;
  }

  function isDraftDurable() {
    return (
      (!dirty && !pending) ||
      (!!storedDraft &&
        !storedDraft.operationOnly &&
        storedDraft.revision === revision &&
        storedDraft.baseVersion === baseVersion &&
        equal(storedDraft.buffer, buffer) &&
        (storedDraft.pending ?? null) === pending)
    );
  }

  function persist() {
    const generation = ++storeGeneration;
    const storeNeeded = dirty || !!pending;
    const keepReceipt = createdHere && !!noteId;
    const next = storeNeeded || keepReceipt ? draftRecord(!storeNeeded) : null;
    durable = !storeNeeded;
    publish();
    writes = writes.then(async () => {
      // Superseded unsent writes can be coalesced. The mutation cannot run until
      // the tail of the queue has persisted its exact immutable envelope.
      if (generation !== storeGeneration) return;
      try {
        await writeDraft(next);
        if (generation === storeGeneration) {
          durable = true;
          storageUnavailable = false;
          publish();
        }
      } catch {
        if (generation === storeGeneration) {
          storageUnavailable = true;
          publish();
        }
      }
    });
    return writes;
  }

  async function storageIdle() {
    let last: Promise<void>;
    do {
      last = writes;
      await last;
    } while (last !== writes);
  }

  function clearTimer() {
    clearTimeout(timer);
    timer = undefined;
  }

  function schedule(reset = false) {
    clearTimer();
    if (reset) due = Date.now() + 800;
    if (
      disposed ||
      suspended ||
      discarding ||
      requiresExplicitSave ||
      composing ||
      !dirty ||
      pending ||
      inFlight ||
      phase !== "unsaved" ||
      note?.archivedAt
    )
      return;
    if ((!noteId && isEmpty(buffer)) || noteValidation(buffer)) return;
    timer = setTimeout(
      () => {
        void flush();
      },
      Math.max(0, due - Date.now()),
    );
  }

  function edit(patch: Partial<NoteBuffer>) {
    if (
      disposed ||
      lifecycleRunning ||
      discarding ||
      pending?.operation === "delete" ||
      phase === "missing" ||
      (note?.archivedAt && !reviewing)
    )
      return;
    const next = { ...buffer, ...patch };
    if (equal(buffer, next)) return;
    buffer = next;
    discardFailed = false;
    revision++;
    dirty =
      pending !== null ||
      (!noteId ? !isEmpty(buffer) : !note || !equal(buffer, bufferOf(note)));
    if (phase !== "conflict" && !pending) {
      phase = dirty || !noteId ? "unsaved" : "saved";
      error = null;
    }
    void persist();
    schedule(true);
  }

  function setComposing(active: boolean) {
    if (composing === active) return;
    composing = active;
    schedule(!active);
  }

  function accept(next: Note) {
    note = next;
    noteId = next.id;
    baseVersion = next.version;
    baseUpdatedAt = next.updatedAt;
    buffer = bufferOf(next);
    dirty = false;
    requiresExplicitSave = false;
    discardFailed = false;
    server = null;
    reviewing = false;
    phase = next.deletedAt ? "missing" : "saved";
    error = null;
  }

  async function compare() {
    phase = "conflict";
    reviewing = false;
    server = null;
    await persist();
    if (!noteId) return;
    try {
      server = await options.get(noteId);
    } catch (cause) {
      if (errorStatus(cause) === 404) phase = "missing";
      else error = cause instanceof Error ? cause.message : null;
    }
    await persist();
  }

  async function apply(mutation: NoteMutation) {
    const retry = pending === mutation;
    phase = "saving";
    error = null;
    pending = mutation;
    void persist();
    await storageIdle();
    if (!durable) {
      // A fresh envelope that never reached storage or transport need not
      // block explicit discard. Keep any replay that may be needed later.
      if (!retry && storedDraft?.pending !== mutation) pending = null;
      durable = isDraftDurable();
      phase = "error";
      publish();
      return;
    }
    try {
      const result = await options.send(mutation);
      const later = buffer;
      const hasLater = revision !== mutation.revision;
      pending = null;
      if (mutation.operation === "create") createdHere = true;
      accept(result);
      if (hasLater) {
        // A move can update the column while an in-flight save acknowledges earlier text.
        // Later text is always retained; the confirmed record supplies the current column.
        buffer = { ...later, statusId: result.statusId };
        dirty = !equal(buffer, bufferOf(result));
        if (dirty && !result.deletedAt) {
          phase = result.archivedAt ? "conflict" : "unsaved";
          server = result.archivedAt ? result : null;
        }
      }
      await persist();
    } catch (cause) {
      const status = errorStatus(cause);
      if (
        status &&
        status >= 400 &&
        status < 500 &&
        ![408, 425, 429].includes(status)
      )
        pending = null;
      error = cause instanceof Error ? cause.message : null;
      if (status === 412) {
        await compare();
      } else {
        phase = status === 404 ? "missing" : status === 0 ? "offline" : "error";
        await persist();
      }
    }
  }

  function run(mutation: NoteMutation) {
    clearTimer();
    inFlight = apply(mutation).finally(() => {
      inFlight = null;
      schedule();
    });
    return inFlight;
  }

  async function flush() {
    clearTimer();
    if (inFlight) return inFlight;
    if (disposed || composing || discarding) return;
    if (pending) return run(pending);
    if (phase === "conflict" || phase === "missing") return;
    if (!dirty || noteValidation(buffer) || note?.archivedAt) return;
    if (noteId && (!note || baseVersion === undefined)) return compare();
    const key = noteId ? (options.key ?? v7)() : draftId;
    requiresExplicitSave = false;
    discardFailed = false;
    const payload = {
      title: buffer.title.trim() || options.untitled,
      content: buffer.content,
    };
    const stamp = { key, revision };
    if (noteId && baseVersion !== undefined)
      return run({
        ...stamp,
        operation: "update",
        noteId,
        expectedVersion: baseVersion,
        payload,
      });
    if (buffer.statusId && !isEmpty(buffer))
      return run({
        ...stamp,
        operation: "create",
        boardId: options.boardId,
        payload: { ...payload, statusId: buffer.statusId },
      });
  }

  async function flushAll() {
    do {
      const currentRevision = revision;
      const currentVersion = note?.version;
      await flush();
      if (!dirty && !pending && !inFlight) return true;
      if (
        phase !== "unsaved" ||
        (revision === currentRevision && note?.version === currentVersion) ||
        noteValidation(buffer)
      )
        return false;
    } while (!composing && !disposed);
    return false;
  }

  async function refresh() {
    if (disposed || inFlight || pending || !noteId || dirty) return;
    try {
      const next = await options.get(noteId);
      if (inFlight || pending || dirty || disposed) return;
      accept(next);
      publish();
    } catch (cause) {
      if (errorStatus(cause) === 404 && !inFlight && !pending && !dirty) {
        phase = "missing";
        publish();
      }
    }
  }

  function receiveRemote(result: Note | undefined, cause?: unknown) {
    if (disposed || inFlight || pending) return;
    if (errorStatus(cause) === 404) {
      phase = "missing";
      publish();
    } else if (result && !dirty && (!note || result.version > note.version)) {
      accept(result);
      publish();
    }
  }

  async function resolveConflict(choice: "server" | "draft") {
    if (!server || phase !== "conflict") return;
    if (choice === "server") {
      accept(server);
      await persist();
      return;
    }
    if (
      !reviewing ||
      server.archivedAt ||
      server.deletedAt ||
      noteValidation(buffer)
    )
      return;
    note = server;
    noteId = server.id;
    baseVersion = server.version;
    baseUpdatedAt = server.updatedAt;
    buffer = { ...buffer, statusId: server.statusId };
    server = null;
    reviewing = false;
    revision++;
    phase = "unsaved";
    error = null;
    await flush();
  }

  async function discard() {
    if (discarding) return false;
    discarding = true;
    clearTimer();
    discardFailed = false;
    try {
      await inFlight;
      await storageIdle();
      if (pending) {
        if (pending.operation === "create" || pending.operation === "update") {
          buffer = { ...buffer, ...pending.payload };
        } else if (note) {
          buffer = bufferOf(note);
        }
        revision = pending.revision;
        await persist();
        return durable;
      }

      // A completed discard must remove the recoverable record or replace it
      // with a content-free creation receipt before removing the in-memory edits.
      if (!storageKnown || (storedDraft && !storedDraft.operationOnly)) {
        const replacement = createdHere && noteId ? draftRecord(true) : null;
        const removal = writeDraft(replacement);
        writes = removal.catch(() => {});
        try {
          await removal;
        } catch {
          discardFailed = true;
          requiresExplicitSave = true;
          storageUnavailable = true;
          durable = isDraftDurable();
          publish();
          return false;
        }
        storageUnavailable = false;
      }

      if (server || note) {
        accept((server ?? note)!);
      } else {
        buffer = empty;
        dirty = false;
        requiresExplicitSave = false;
      }
      durable = true;
      publish();
      return true;
    } finally {
      discarding = false;
    }
  }

  async function lifecycle(
    action:
      | { operation: "move"; payload: MoveNote }
      | { operation: "archive"; payload: ArchiveNote }
      | { operation: "delete" },
  ) {
    if (lifecycleRunning || requiresExplicitSave) return false;
    lifecycleRunning = true;
    try {
      if (
        !(await flushAll()) ||
        !note?.id ||
        note.deletedAt ||
        phase === "missing" ||
        phase === "conflict"
      )
        return false;
      const acknowledged = note.version;
      await run({
        ...action,
        noteId: note.id,
        expectedVersion: acknowledged,
        key: (options.key ?? v7)(),
        revision,
      });
      return !pending && note.version !== acknowledged;
    } finally {
      lifecycleRunning = false;
    }
  }

  // Recovered unsent text waits for an explicit save, even when its base still
  // matches. A previous discard may have been denied by local storage.
  schedule(true);

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    edit,
    setComposing,
    flush,
    flushAll,
    discard,
    lifecycle,
    resolveConflict,
    compare,
    refresh,
    receiveRemote,
    storageIdle,
    retryPending: flush,
    review() {
      if (phase === "conflict" && server && !server.archivedAt) {
        reviewing = true;
        publish();
      }
    },
    async quiesce() {
      suspended = true;
      clearTimer();
      await inFlight;
      await storageIdle();
    },
    resume() {
      suspended = false;
      schedule();
    },
    dispose() {
      disposed = true;
      clearTimer();
      listeners.clear();
    },
  };
}
