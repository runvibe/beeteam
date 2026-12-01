import { BoardTextLease } from "./ownership";
import { runtimeConfig } from "@/runtime";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { v7 } from "uuid";
import type { BoardTextsApi } from "@/api/board-texts";
import { textDraftStore as store } from "./draft-store";
import { TextController } from "./save-controller";
import { TextHistory } from "./history";
import {
  bufferOf,
  defaultStyle,
  summaryOf,
  type TextDraft,
  type TextSummary,
  type TextBuffer,
  type TextFrame,
} from "./types";
export class TextSession {
  controllers = new Map<string, TextController>();
  history = new TextHistory();
  version = 0;
  listeners = new Set<() => void>();
  recovered = false;
  error?: unknown;
  readonly lease: BoardTextLease;
  readonly board: string;
  readonly api: BoardTextsApi;
  constructor(board: string, api: BoardTextsApi) {
    this.board = board;
    this.api = api;
    const scope =
      window.__BEE_LOCAL_DRAFT_SCOPE__ ??
      new URL(runtimeConfig.apiBaseUrl, location.origin).href;
    this.lease = new BoardTextLease(
      JSON.stringify(["beeteam-board-text", scope, board]),
    );
    this.lease.subscribe(this.emit);
  }
  emit = () => {
    this.version++;
    this.listeners.forEach((f) => f());
  };
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.version;
  add(id: string, buffer: TextBuffer, draft?: TextDraft) {
    const c = new TextController(
      this.board,
      id,
      this.api,
      {
        save: (id, draft) => {
          if (this.lease.status !== "owner")
            return Promise.reject(Error("draft_owned_elsewhere"));
          return store.save(id, draft);
        },
        remove: (id) => {
          if (this.lease.status !== "owner")
            return Promise.reject(Error("draft_owned_elsewhere"));
          return store.remove(id);
        },
      },
      buffer,
      draft,
    );
    this.controllers.set(id, c);
    let baseEpoch = c.snapshot().baseEpoch;
    c.subscribe(() => {
      if (c.snapshot().baseEpoch !== baseEpoch) {
        baseEpoch = c.snapshot().baseEpoch;
        this.history.invalidate(c);
      }
      this.emit();
    });
    c.onCommit((write, result) => {
      if (write.history) return;
      if (write.operation === "convert-to-note" && "text" in result)
        this.history.record(
          {
            controller: c,
            before: bufferOf(result.text),
            after: null,
            kind: "conversion",
            conversion: result,
            time: Date.now(),
            order: write.order,
          },
          true,
        );
      if (write.operation === "delete" && !("text" in result))
        this.history.record(
          {
            controller: c,
            before: bufferOf(result),
            after: null,
            kind: "change",
            time: Date.now(),
            order: write.order,
          },
          true,
        );
      this.emit();
    });
    this.emit();
    return c;
  }
  async recover() {
    if (this.recovered) return;
    this.recovered = true;
    try {
      for (const row of await store.list()) {
        if (row.boardId !== this.board || this.controllers.has(row.id))
          continue;
        const d = await store.load(row.id);
        if (d) {
          if (!d.base && !d.pending && !d.buffer.content.trim()) {
            await store.remove(row.id);
            continue;
          }
          const c = this.add(row.id, d.buffer, d);
          if (d.pending || d.dirty) void c.flush();
        }
      }
    } catch (e) {
      this.error = e;
      this.recovered = false;
      this.emit();
    }
  }
  find(id: string) {
    return (
      this.controllers.get(id) ??
      [...this.controllers.values()].find((c) => c.snapshot().base?.id === id)
    );
  }
  private opening = new Map<string, Promise<TextController>>();
  open(id: string): Promise<TextController> {
    const found = this.find(id);
    if (found) return Promise.resolve(found);
    const pending = this.opening.get(id);
    if (pending) return pending;
    const load = this.api
      .get(id)
      .then((base) =>
        this.add(id, bufferOf(base), {
          format: "board-text",
          boardId: this.board,
          base,
          buffer: bufferOf(base),
          revision: 0,
          dirty: false,
        }),
      )
      .finally(() => this.opening.delete(id));
    this.opening.set(id, load);
    return load;
  }
  create(frame: TextFrame) {
    return this.add(v7(), { content: "", style: { ...defaultStyle }, frame });
  }
  edit(
    c: TextController,
    buffer: TextBuffer,
    typing = false,
    selection?: [number, number],
  ) {
    if (this.history.busy || this.history.blocked || c.locked()) return;
    const old = c.snapshot();
    const before =
      !old.base && !old.buffer.content.trim()
        ? null
        : structuredClone(old.buffer);
    if (before !== null || buffer.content.trim())
      this.history.record({
        controller: c,
        selectionBefore: [...c.selection],
        selectionAfter: selection ?? [...c.selection],
        before,
        after: structuredClone(buffer),
        kind: typing ? "typing" : "change",
        time: Date.now(),
      });
    if (selection) c.selection = selection;
    c.edit(buffer);
  }
  private refreshing = new Set<string>();
  async reconcile(server: TextSummary[]) {
    await Promise.all(
      server.map(async (summary) => {
        const c = this.find(summary.id);
        if (
          !c ||
          c.isDirty() ||
          c.hasPending() ||
          !c.snapshot().base ||
          summary.version <= c.snapshot().base!.version ||
          this.refreshing.has(summary.id)
        )
          return;
        this.refreshing.add(summary.id);
        try {
          await c.acceptRemote(
            await this.api.get(summary.id),
            this.lease.status === "owner",
          );
        } finally {
          this.refreshing.delete(summary.id);
        }
      }),
    );
  }
  summaries(server: TextSummary[]) {
    const map = new Map(server.map((t) => [t.id, t]));
    for (const c of this.controllers.values()) {
      const s = c.snapshot();
      if (s.discarded) continue;
      const id = s.base?.id ?? c.draftId;
      if (s.base?.deletedAt || s.base?.convertedAt) {
        map.delete(id);
        continue;
      }
      map.set(id, {
        ...(s.base
          ? summaryOf(s.base)
          : {
              id,
              boardId: this.board,
              version: 0,
              deletedAt: null,
              convertedAt: null,
              convertedNoteId: null,
              conversionId: null,
            }),
        ...s.buffer,
        preview: s.buffer.content,
        previewTruncated: false,
      });
    }
    return [...map.values()].filter((t) => !t.deletedAt && !t.convertedAt);
  }
  flush() {
    this.history.close();
    return Promise.all([...this.controllers.values()].map((c) => c.finish()));
  }
}
const tracked = new Set<TextSession>();
let guardInstalled = false;
function protectDrafts(e: BeforeUnloadEvent) {
  for (const session of tracked) {
    if (session.lease.status !== "owner") continue;
    void session.flush();
    if (
      [...session.controllers.values()].some(
        (c) =>
          !c.snapshot().durable &&
          (c.snapshot().buffer.content || c.hasPending()),
      )
    ) {
      e.preventDefault();
      e.returnValue = "";
    }
  }
}
const sessions = new WeakMap<BoardTextsApi, Map<string, TextSession>>();
export function useBoardTexts(
  api: BoardTextsApi,
  board: string,
  readOnly = false,
) {
  const profile =
    window.__BEE_LOCAL_DRAFT_SCOPE__ ??
    new URL(runtimeConfig.apiBaseUrl, location.origin).href;
  const sessionKey = JSON.stringify([profile, board]);
  const session = useMemo(() => {
    let byBoard = sessions.get(api);
    if (!byBoard) {
      byBoard = new Map();
      sessions.set(api, byBoard);
    }
    let s = byBoard.get(sessionKey);
    if (!s) {
      s = new TextSession(board, api);
      byBoard.set(sessionKey, s);
    }
    return s;
  }, [api, board, sessionKey]);
  useSyncExternalStore(session.subscribe, session.snapshot);
  const query = useQuery({
    queryKey: ["board-texts", board],
    queryFn: async ({ signal }) => {
      const items: TextSummary[] = [];
      let offset = 0;
      do {
        const page = await api.list(board, offset, "all", signal);
        items.push(...page.items);
        if (!page.hasMore || page.nextOffset === null) break;
        offset = page.nextOffset;
      } while (true);
      return items;
    },
  });
  useEffect(() => {
    if (!readOnly) session.lease.acquire();
    if (session.lease.status !== "owner") return;
    void session.recover();
    tracked.add(session);
    if (!guardInstalled) {
      window.addEventListener("beforeunload", protectDrafts);
      guardInstalled = true;
    }
    return () => {
      void session.flush();
    };
  }, [session, readOnly, session.lease.status]);
  useEffect(() => {
    if (query.data)
      void session.reconcile(query.data).catch((e) => {
        session.error = e;
        session.emit();
      });
  }, [query.data, session, session.controllers.size]);
  return {
    converted: (query.data ?? []).filter((t) => t.convertedAt && !t.deletedAt),
    session,
    texts: session.summaries(query.data ?? []),
    complete: query.isSuccess,
    error: query.error ?? session.error,
    reload: query.refetch,
  };
}
