import { t } from "@/i18n";
import { runtimeConfig } from "../runtime";

export type DraftKind = "agent" | "team" | "board" | "task" | "note" | "board-text" | "board-object";
export type DraftSummary = {
  id: string;
  workflow: "manual-creation" | "note" | "task-move" | "board-text" | "board-object" | "unknown";
  title: string;
  boardId?: string;
  noteId?: string;
  origin?: string;
  dirty: boolean;
  pending: boolean;
  completed: boolean;
  operationOnly: boolean;
  corrupt: boolean;
};
type ListPage = { items: DraftSummary[]; nextOffset: number | null };
type Request = {
  operation: "load" | "save" | "remove" | "list";
  kind: DraftKind;
  id?: string;
  value?: unknown;
  offset?: number;
};
declare global {
  interface Window {
    __BEE_LOCAL_DRAFT_SCOPE__?: string;
  }
}
const kinds = new Set(["agent", "team", "board", "task", "note", "board-text", "board-object"]);
const maxBytes = 8 * 1024 * 1024;
const listPageSize = 100;

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function preview(value: unknown, limit = 256): string | undefined {
  if (typeof value !== "string") return undefined;
  let result = "";
  let length = 0;
  for (const character of value) {
    if (length === limit) break;
    result += character;
    length++;
  }
  return result;
}

function readSummary(value: unknown): DraftSummary {
  const row = object(value);
  if (!row || typeof row.id !== "string")
    throw new Error(t("errors.theApiReturnedAnInvalidResponse"));
  const workflow =
    row.workflow === "manual-creation" || row.workflow === "note" || row.workflow === "task-move" || row.workflow === "board-text" || row.workflow === "board-object"
      ? row.workflow
      : "unknown";
  const boardId = preview(row.boardId);
  const noteId = preview(row.noteId);
  const origin = preview(row.origin, 4096);
  return {
    id: row.id,
    workflow,
    title: preview(row.title) ?? "",
    ...(boardId === undefined ? {} : { boardId }),
    ...(noteId === undefined ? {} : { noteId }),
    ...(origin === undefined ? {} : { origin }),
    dirty: row.dirty === true,
    pending: row.pending === true,
    completed: row.completed === true,
    operationOnly: row.operationOnly === true,
    corrupt: row.corrupt === true || workflow === "unknown",
  };
}

/** Listing deliberately exposes only fields needed to identify a draft. */
export function summarizeDraft(id: string, value: unknown): DraftSummary {
  const record = object(value);
  const base: DraftSummary = {
    id,
    workflow: "unknown",
    title: "",
    dirty: false,
    pending: false,
    completed: false,
    operationOnly: false,
    corrupt: true,
  };
  if (record?.format === "task-move" && typeof record.taskId === "string" && typeof record.boardId === "string" && object(record.pending)) {
    return { ...base, workflow: "task-move", title: preview(record.title) ?? "", boardId: preview(record.boardId), operationOnly: true, pending: true, corrupt: false };
  }
  if (record?.format === "manual-creation") {
    const draft = object(record.value);
    const fields = object(draft?.fields);
    if (!draft || !fields) return base;
    const closed = draft.closed === true;
    const completed =
      !closed && (!!object(draft.receipt) || draft.phase === "completed");
    const boardId = preview(fields.boardId);
    const origin = preview(draft.origin, 4096);
    return {
      ...base,
      workflow: "manual-creation",
      title: preview(fields.title) ?? preview(fields.name) ?? "",
      ...(boardId === undefined ? {} : { boardId }),
      ...(origin === undefined ? {} : { origin }),
      dirty: !closed && draft.dirty === true,
      pending:
        !closed && !!object(draft.envelope) && draft.phase !== "completed",
      completed,
      corrupt: false,
    };
  }
  const buffer = object(record?.buffer);
  const boardId = preview(record?.boardId);
  if (!record || !buffer || boardId === undefined) return base;
  if (record.format === "board-object") return {...base, workflow:"board-object", boardId, title:preview(buffer.kind) ?? "", dirty:record.dirty === true, pending:!!object(record.pending), corrupt:false};
  if (record.format === "board-text") return {...base, workflow:"board-text", boardId, title:preview(buffer.content) ?? "", dirty:record.dirty === true, pending:!!object(record.pending), corrupt:false};
  const noteId = preview(record.noteId);
  const operationOnly = record.operationOnly === true;
  return {
    ...base,
    workflow: "note",
    title: preview(buffer.title) ?? "",
    boardId,
    ...(noteId === undefined ? {} : { noteId }),
    dirty: !operationOnly,
    pending: !!object(record.pending),
    operationOnly,
    corrupt: false,
  };
}

/** Persistent drafts deliberately fail closed: callers must display storage failures. */
export function createLocalDraftStore(
  options: {
    scope?: string;
    indexedDB?: IDBFactory;
    native?: (request: Request) => Promise<unknown>;
  } = {},
) {
  const scope =
    options.scope ??
    new URL(runtimeConfig.apiBaseUrl, location.origin).href.replace(/\/$/, "");
  let database: Promise<IDBDatabase> | undefined;
  const open = () =>
    (database ??= new Promise((resolve, reject) => {
      const factory = options.indexedDB ?? globalThis.indexedDB;
      if (!factory) {
        reject(new Error(t("drafts.storageUnavailable")));
        return;
      }
      const request = factory.open("beeteam-local-drafts", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("drafts");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        database = undefined;
        reject(request.error);
      };
      request.onblocked = () => {
        database = undefined;
        reject(new Error(t("drafts.storageBlocked")));
      };
    }));
  async function execute(request: Request): Promise<unknown> {
    if (
      !kinds.has(request.kind) ||
      (request.operation !== "list" && !request.id)
    )
      throw new Error(t("drafts.invalidIdentity"));
    if (
      request.value !== undefined &&
      new TextEncoder().encode(JSON.stringify(request.value)).length > maxBytes
    )
      throw new Error(t("drafts.tooLarge"));
    if (options.native) return options.native(request);
    if (window.__BEE_LOCAL_DRAFT_SCOPE__) {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke("local_drafts", { request });
    }
    const db = await open();
    const prefix = `${scope}\u0000${request.kind}\u0000`;
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(
        "drafts",
        request.operation === "save" || request.operation === "remove"
          ? "readwrite"
          : "readonly",
      );
      const store = transaction.objectStore("drafts");
      let result: unknown = null;
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () =>
        reject(transaction.error ?? new Error(t("drafts.writeAborted")));
      if (request.operation === "save")
        store.put(request.value, prefix + request.id);
      else if (request.operation === "remove")
        store.delete(prefix + request.id);
      else if (request.operation === "load") {
        const read = store.get(prefix + request.id);
        read.onsuccess = () => {
          result = read.result ?? null;
        };
      } else {
        const offset = request.offset ?? 0;
        const page: ListPage = { items: [], nextOffset: null };
        result = page;
        let positioned = offset === 0;
        const cursor = store.openCursor(
          IDBKeyRange.bound(prefix, prefix + "\uffff"),
          "prev",
        );
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return;
          if (!positioned) {
            positioned = true;
            row.advance(offset);
            return;
          }
          if (page.items.length === listPageSize) {
            page.nextOffset = offset + page.items.length;
            return;
          }
          page.items.push(
            summarizeDraft(String(row.key).slice(prefix.length), row.value),
          );
          row.continue();
        };
      }
    });
  }
  return {
    load: <T>(kind: DraftKind, id: string) =>
      execute({ operation: "load", kind, id }) as Promise<T | null>,
    save: async <T>(kind: DraftKind, id: string, value: T) => {
      await execute({ operation: "save", kind, id, value });
    },
    remove: async (kind: DraftKind, id: string) => {
      await execute({ operation: "remove", kind, id });
    },
    async list(kind: DraftKind): Promise<DraftSummary[]> {
      const summaries = new Map<string, DraftSummary>();
      let offset = 0;
      while (true) {
        const page = (await execute({
          operation: "list",
          kind,
          offset,
        })) as ListPage;
        if (
          !page ||
          !Array.isArray(page.items) ||
          page.items.length > listPageSize ||
          (page.nextOffset !== null &&
            (!page.items.length ||
              !Number.isSafeInteger(page.nextOffset) ||
              page.nextOffset <= offset))
        ) {
          throw new Error(t("errors.theApiReturnedAnInvalidResponse"));
        }
        for (const item of page.items) {
          const summary = readSummary(item);
          summaries.set(summary.id, summary);
        }
        if (page.nextOffset === null) return [...summaries.values()];
        offset = page.nextOffset;
      }
    },
  };
}
export const localDraftStore = createLocalDraftStore();
