import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { v7 } from "uuid";
import type { BoardObjectsApi } from "@/api/board-objects";
import type { TextSession } from "../board-text/use-board-texts";
import { ObjectController } from "./object-controller";
import { objectDraftStore as store } from "./object-draft-store";
import { binaryDraftStore, canvasScope } from "./binary-draft-store";
import { CanvasHistory } from "./history";
import { objectCommand } from "./object-history-adapter";
import { attachTextHistory } from "./text-history-adapter";
import {
  bufferOf,
  type ObjectBuffer,
  type ObjectDraft,
  type ObjectSummary,
  type BlobRef,
} from "./types";
export class CanvasSession {
  readonly board: string;
  readonly api: BoardObjectsApi;
  readonly text: TextSession;
  readonly controllers = new Map<string, ObjectController>();
  readonly history: CanvasHistory;
  version = 0;
  error?: unknown;
  recovered = false;
  private listeners = new Set<() => void>();
  private opening = new Map<string, Promise<ObjectController>>();
  private refreshing = new Set<string>();
  constructor(board: string, api: BoardObjectsApi, text: TextSession) {
    this.board = board;
    this.api = api;
    this.text = text;
    this.history = new CanvasHistory(async () => {
      await this.flush();
      if (
        [...this.controllers.values()].some(
          (c) =>
            !c.snapshot().incomplete &&
            (c.hasPending() ||
              c.isDirty() ||
              c.snapshot().phase === "conflict"),
        ) ||
        [...this.text.controllers.values()].some(
          (c) =>
            c.hasPending() || c.isDirty() || c.snapshot().phase === "conflict",
        )
      )
        throw Error("history_pending");
    });
    attachTextHistory(text, this.history);
    text.subscribe(() => {
      text.history.blocked = this.history.busy || !!this.history.pending;
      this.emit();
    });
  }
  emit = () => {
    this.version++;
    this.listeners.forEach((f) => f());
  };
  snapshot = () => this.version;
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  get owner() {
    return this.text.lease.status === "owner";
  }
  add(id: string, buffer: ObjectBuffer, draft?: ObjectDraft) {
    const c = new ObjectController(
      this.board,
      id,
      this.api,
      {
        save: (id, d) =>
          this.owner
            ? store.save(id, d)
            : Promise.reject(Error("draft_owned_elsewhere")),
        remove: (id) =>
          this.owner
            ? store.remove(id)
            : Promise.reject(Error("draft_owned_elsewhere")),
      },
      buffer,
      draft,
    );
    this.controllers.set(id, c);
    let epoch = c.snapshot().baseEpoch;
    let blobId = draft?.blobRef?.id,
      cleaning = false;
    const cleanup = () => {
      if (
        !blobId ||
        cleaning ||
        !c.snapshot().base ||
        !c.snapshot().durable ||
        c.pendingWrite()?.operation === "image"
      )
        return;
      cleaning = true;
      void binaryDraftStore
        .remove(blobId)
        .then(
          () => {
            blobId = undefined;
          },
          (e) => {
            this.error = e;
          },
        )
        .finally(() => {
          cleaning = false;
        });
    };
    c.subscribe(() => {
      if (epoch !== c.snapshot().baseEpoch) {
        epoch = c.snapshot().baseEpoch;
        this.history.invalidate(`object:${c.draftId}`);
        this.text.history.blocked = this.history.busy || !!this.history.pending;
        this.text.emit();
      }
      cleanup();
      this.emit();
    });
    cleanup();
    c.onCommit((write, result) => {
      if (!write.history && write.operation === "delete")
        this.history.record(
          objectCommand(c, bufferOf(result), null, write.order),
        );
      this.emit();
    });
    this.emit();
    return c;
  }
  find(id: string) {
    return (
      this.controllers.get(id) ??
      [...this.controllers.values()].find((c) => c.snapshot().base?.id === id)
    );
  }
  open(id: string): Promise<ObjectController> {
    const found = this.find(id);
    if (found) return Promise.resolve(found);
    const prior = this.opening.get(id);
    if (prior) return prior;
    const load = this.api
      .get(id)
      .then((base) =>
        this.add(id, bufferOf(base), {
          format: "board-object",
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
  create(buffer: ObjectBuffer, incomplete = false) {
    if (!this.owner || this.history.busy || this.history.pending)
      throw Error("canvas_read_only");
    this.text.history.close();
    const c = this.add(v7(), buffer);
    if (incomplete)
      void c.checkpoint(buffer).catch((e) => {
        this.error = e;
        this.emit();
      });
    else {
      this.history.record(objectCommand(c, null, bufferOf(buffer)));
      void c.flush();
    }
    return c;
  }
  complete(c: ObjectController, buffer: ObjectBuffer) {
    if (!this.owner || this.history.busy || this.history.pending) return;
    this.text.history.close();
    this.history.record(objectCommand(c, null, bufferOf(buffer)));
    void c.complete(buffer);
  }
  async image(buffer: ObjectBuffer, blobRef: BlobRef) {
    if (!this.owner || this.history.busy || this.history.pending)
      throw Error("canvas_read_only");
    const draft: ObjectDraft = {
      format: "board-object",
      boardId: this.board,
      buffer,
      revision: 0,
      dirty: true,
      blobRef,
    };
    const c = this.add(blobRef.id, buffer, draft);
    c.edit(buffer);
    this.text.history.close();
    this.history.record(objectCommand(c, null, bufferOf(buffer)));
    await c.flush();

    return c;
  }
  edit(
    c: ObjectController,
    buffer: ObjectBuffer,
    expected?: { version?: number; baseEpoch: number },
  ) {
    if (
      expected &&
      (c.snapshot().baseEpoch !== expected.baseEpoch ||
        c.snapshot().base?.version !== expected.version)
    )
      return false;
    if (!this.owner || this.history.busy || this.history.pending || c.locked())
      return;
    this.text.history.close();
    this.history.record(
      objectCommand(c, bufferOf(c.snapshot().buffer), bufferOf(buffer)),
    );
    c.edit(buffer);
    return true;
  }
  async remove(c: ObjectController) {
    if (!this.owner || this.history.busy || this.history.pending) return;
    this.text.history.close();
    await c.operation("delete");
    this.emit();
  }
  async discard(c: ObjectController) {
    await c.discard();
    await binaryDraftStore.remove(c.draftId);
    this.emit();
  }
  async recover() {
    if (this.recovered || !this.owner) return;
    this.recovered = true;
    try {
      for (const row of await store.list()) {
        if (row.boardId !== this.board || this.controllers.has(row.id))
          continue;
        const d = await store.load(row.id);
        if (!d) continue;
        const c = this.add(row.id, d.buffer, d);
        if (!d.incomplete && (d.pending || d.dirty)) await c.flush();
      }
    } catch (e) {
      this.error = e;
      this.recovered = false;
      this.emit();
    }
  }
  async reconcile(rows: ObjectSummary[]) {
    await Promise.all(
      rows.map(async (row) => {
        const c = this.find(row.id);
        if (
          !c ||
          c.isDirty() ||
          c.hasPending() ||
          !c.snapshot().base ||
          row.version <= c.snapshot().base!.version ||
          this.refreshing.has(row.id)
        )
          return;
        this.refreshing.add(row.id);
        try {
          await c.acceptRemote(await this.api.get(row.id), this.owner);
        } finally {
          this.refreshing.delete(row.id);
        }
      }),
    );
  }
  summaries(rows: ObjectSummary[]) {
    const map = new Map(rows.map((r) => [r.id, r]));
    for (const c of this.controllers.values()) {
      const s = c.snapshot(),
        id = s.base?.id ?? c.draftId;
      if (s.discarded || s.base?.deletedAt) {
        map.delete(id);
        continue;
      }
      map.set(id, {
        ...s.base,
        id,
        boardId: this.board,
        version: s.base?.version ?? 0,
        deletedAt: null,
        ...s.buffer,
        previewTruncated: false,
      } as ObjectSummary);
    }
    return [...map.values()].filter((r) => !r.deletedAt);
  }
  async flush() {
    if (!this.owner) return;
    await Promise.all([
      this.text.flush(),
      ...[...this.controllers.values()].map((c) => c.flush()),
    ]);
  }
  async travel(redo = false) {
    const run = this.history.travel(redo);
    this.text.history.blocked = true;
    this.text.emit();
    this.emit();
    try {
      await run;
    } finally {
      this.text.history.blocked = !!this.history.pending;
      this.text.emit();
      this.emit();
    }
  }
}
const sessions = new WeakMap<BoardObjectsApi, Map<string, CanvasSession>>(),
  tracked = new Set<CanvasSession>();
let guard = false;
export function useCanvasSession(
  board: string,
  api: BoardObjectsApi,
  text: TextSession,
  readOnly: boolean,
) {
  const key = JSON.stringify([canvasScope(), board]);
  const session = useMemo(() => {
    let map = sessions.get(api);
    if (!map) {
      map = new Map();
      sessions.set(api, map);
    }
    let s = map.get(key);
    if (!s) {
      s = new CanvasSession(board, api, text);
      map.set(key, s);
    }
    return s;
  }, [api, board, key, text]);
  useSyncExternalStore(session.subscribe, session.snapshot);
  const query = useQuery({
    queryKey: ["board-objects", board],
    queryFn: async ({ signal }) => {
      const rows: ObjectSummary[] = [];
      let offset = 0;
      do {
        const p = await api.list(board, offset, signal);
        rows.push(...p.items);
        if (!p.hasMore || p.nextOffset === null) break;
        offset = p.nextOffset;
      } while (true);
      return rows;
    },
  });
  useEffect(() => {
    if (readOnly || !session.owner) return;
    void session.recover();
    tracked.add(session);
    if (!guard) {
      guard = true;
      window.addEventListener("beforeunload", (e) => {
        for (const s of tracked) {
          if (!s.owner) continue;
          void s.flush();
          if (
            [...s.controllers.values()].some(
              (c) => !c.snapshot().durable && !c.snapshot().discarded,
            )
          ) {
            e.preventDefault();
            e.returnValue = "";
          }
        }
      });
    }
    return () => {
      void session.flush();
    };
  }, [session, session.owner, readOnly]);
  useEffect(() => {
    if (query.data)
      void session.reconcile(query.data).catch((e) => {
        session.error = e;
        session.emit();
      });
  }, [session, query.data, session.controllers.size]);
  return {
    session,
    objects: session.summaries(query.data ?? []),
    all: query.data ?? [],
    complete: query.isSuccess,
    error: query.error ?? session.error,
    reload: query.refetch,
  };
}
