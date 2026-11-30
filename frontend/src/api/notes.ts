import { createTransport, type HttpOptions } from "./http-transport";
import { createWorkerTransport } from "./worker-transport";
import type { Filters } from "./types";
import type { Note } from "./generated/kanban/Note";
import type { NoteSummary } from "./generated/kanban/NoteSummary";
import type { BoardCard } from "./generated/kanban/BoardCard";
import type { BoardCardsPage } from "./generated/kanban/BoardCardsPage";
import type { NotePage } from "./generated/kanban/NotePage";
import type { UpdateNote } from "./generated/kanban/UpdateNote";
import type { CreateNote } from "./generated/kanban/CreateNote";
import type { MoveNote } from "./generated/kanban/MoveNote";
import type { ArchiveNote } from "./generated/kanban/ArchiveNote";

export type {
  Note,
  NoteSummary,
  BoardCard,
  BoardCardsPage,
  UpdateNote,
  CreateNote,
  MoveNote,
  ArchiveNote,
};
export type NoteFilters = Pick<
  Filters,
  "statusId" | "archived" | "title" | "updatedFrom" | "offset" | "limit"
>;
export type BoardCardFilters = Omit<NoteFilters, "archived"> &
  Pick<Filters, "executorAgentId" | "blocked"> & {
    statusId: string;
    kind?: "all" | "task" | "note";
  };
const collection = (boardId: string, path: "notes" | "cards") =>
  `/boards/${encodeURIComponent(boardId)}/${path}`;
const entity = (noteId: string) => `/notes/${encodeURIComponent(noteId)}`;

function filterQuery(filters: NoteFilters | BoardCardFilters) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== null && value !== "")
      query.set(key, String(value));
  return query.size ? `?${query}` : "";
}

export function createNotesApi(options: HttpOptions = {}) {
  const baseUrl = (options.baseUrl ?? "/api/v2")
    .replace(/\/$/, "")
    .replace(/\/v1$/, "/v2");
  const request = options.expectedAppVersion
    ? createWorkerTransport({ ...options, baseUrl }).request
    : createTransport({ ...options, baseUrl });
  function mutate(
    path: string,
    method: "POST" | "PATCH" | "DELETE",
    key: string,
    version?: number,
    body?: object,
  ) {
    return request<Note>(path, {
      method,
      headers: {
        "Idempotency-Key": key,
        ...(version === undefined ? {} : { "If-Match": `"${version}"` }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  return {
    get: (noteId: string, signal?: AbortSignal) =>
      request<Note>(entity(noteId), { signal }),
    list: (boardId: string, filters: NoteFilters = {}, signal?: AbortSignal) =>
      request<NotePage>(collection(boardId, "notes") + filterQuery(filters), {
        signal,
      }),
    listBoardCards: (
      boardId: string,
      filters: BoardCardFilters,
      signal?: AbortSignal,
    ) =>
      request<BoardCardsPage>(
        collection(boardId, "cards") + filterQuery(filters),
        { signal },
      ),
    create: (boardId: string, input: CreateNote, key: string) =>
      mutate(collection(boardId, "notes"), "POST", key, undefined, input),
    update: (noteId: string, input: UpdateNote, version: number, key: string) =>
      mutate(entity(noteId), "PATCH", key, version, input),
    move: (noteId: string, input: MoveNote, version: number, key: string) =>
      mutate(entity(noteId) + "/move", "POST", key, version, input),
    archive: (
      noteId: string,
      input: ArchiveNote,
      version: number,
      key: string,
    ) => mutate(entity(noteId) + "/archive", "POST", key, version, input),
    delete: (noteId: string, version: number, key: string) =>
      mutate(entity(noteId), "DELETE", key, version),
  };
}

export type NotesApi = ReturnType<typeof createNotesApi>;
