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
  readonly board: string;
  readonly api: BoardTextsApi;
  constructor(board: string, api: BoardTextsApi) {
    this.board = board;
    this.api = api;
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
      store,
      buffer,
      draft,
    );
    this.controllers.set(id, c);
    c.subscribe(this.emit);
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
    const old = c.snapshot();
    const before =
      !old.base && !old.buffer.content ? null : structuredClone(old.buffer);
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
  summaries(server: TextSummary[]) {
    const map = new Map(server.map((t) => [t.id, t]));
    for (const c of this.controllers.values()) {
      const s = c.snapshot();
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
    for (const c of this.controllers.values()) void c.flush();
  }
}
const tracked = new Set<TextSession>();
let guardInstalled = false;
function protectDrafts(e: BeforeUnloadEvent) {
  for (const session of tracked) {
    session.flush();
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
export function useBoardTexts(api: BoardTextsApi, board: string) {
  const session = useMemo(() => {
    let byBoard = sessions.get(api);
    if (!byBoard) {
      byBoard = new Map();
      sessions.set(api, byBoard);
    }
    let s = byBoard.get(board);
    if (!s) {
      s = new TextSession(board, api);
      byBoard.set(board, s);
    }
    return s;
  }, [api, board]);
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
    void session.recover();
    tracked.add(session);
    if (!guardInstalled) {
      window.addEventListener("beforeunload", protectDrafts);
      guardInstalled = true;
    }
    return () => session.flush();
  }, [session]);
  return {
    converted: (query.data ?? []).filter((t) => t.convertedAt && !t.deletedAt),
    session,
    texts: session.summaries(query.data ?? []),
    complete: query.isSuccess,
    error: query.error ?? session.error,
    reload: query.refetch,
  };
}
