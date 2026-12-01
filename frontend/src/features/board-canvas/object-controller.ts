import { nextCanvasOrder } from "./history-sequence";
import { v7 } from "uuid";
import { ApiError } from "@/api/types";
import {
  bufferOf,
  type BoardObject,
  type ObjectBuffer,
  type ObjectDraft,
  type ObjectWrite,
} from "./types";
export type ObjectApi = {
  get(id: string): Promise<BoardObject>;
  write(write: ObjectWrite): Promise<BoardObject>;
};
export type ObjectStore = {
  save(id: string, draft: ObjectDraft): Promise<void>;
  remove(id: string): Promise<void>;
};
export type ObjectSaveState = {
  buffer: ObjectBuffer;
  base?: BoardObject;
  phase: "saved" | "saving" | "offline" | "error" | "conflict";
  durable: boolean;
  incomplete: boolean;
  discarded?: boolean;
  error?: unknown;
  baseEpoch: number;
};
export class ObjectController {
  private draft: ObjectDraft;
  private state: ObjectSaveState;
  private listeners = new Set<() => void>();
  private commits = new Set<(p: ObjectWrite, r: BoardObject) => void>();
  private chain: Promise<unknown> = Promise.resolve();
  private running?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private persistenceRevision = 0;
  private comparison?: BoardObject;
  private completed = new Map<string, BoardObject>();
  private latestCompleted?: string;
  readonly boardId: string;
  readonly draftId: string;
  private api: ObjectApi;
  private store: ObjectStore;
  constructor(
    boardId: string,
    draftId: string,
    api: ObjectApi,
    store: ObjectStore,
    buffer: ObjectBuffer,
    saved?: ObjectDraft,
  ) {
    this.boardId = boardId;
    this.draftId = draftId;
    this.api = api;
    this.store = store;
    this.draft = saved
      ? structuredClone(saved)
      : {
          format: "board-object",
          boardId,
          buffer: structuredClone(buffer),
          revision: 0,
          dirty: true,
        };
    this.state = {
      buffer: this.draft.buffer,
      base: this.draft.base,
      phase: this.draft.dirty || this.draft.pending ? "offline" : "saved",
      durable: !!saved,
      incomplete: !!this.draft.incomplete,
      baseEpoch: 0,
    };
  }
  snapshot = () => this.state;
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  onCommit(f: (p: ObjectWrite, r: BoardObject) => void) {
    this.commits.add(f);
    return () => {
      this.commits.delete(f);
    };
  }
  private emit(p: Partial<ObjectSaveState> = {}) {
    this.state = {
      ...this.state,
      ...p,
      buffer: this.draft.buffer,
      base: this.draft.base,
      incomplete: !!this.draft.incomplete,
    };
    this.listeners.forEach((f) => f());
  }
  private persist() {
    const revision = ++this.persistenceRevision,
      copy = structuredClone(this.draft);
    const run = this.chain
      .catch(() => {})
      .then(() => this.store.save(this.draftId, copy));
    this.chain = run;
    return run.then(
      () => {
        if (revision === this.persistenceRevision) this.emit({ durable: true });
      },
      (e) => {
        this.emit({ durable: false, phase: "error", error: e });
        throw e;
      },
    );
  }
  isDirty() {
    return this.draft.dirty;
  }
  hasPending() {
    return !!this.draft.pending;
  }
  pendingWrite() {
    return this.draft.pending;
  }
  resultFor(key: string) {
    return this.completed.get(key);
  }
  consumeResult(key: string) {
    const result = this.completed.get(key);
    this.completed.delete(key);
    return result;
  }
  locked() {
    return (
      !!this.draft.pending &&
      !["create", "image", "update"].includes(this.draft.pending.operation)
    );
  }
  edit(buffer: ObjectBuffer) {
    if (this.locked() || this.state.discarded) return;
    this.draft.buffer = structuredClone(buffer);
    this.draft.revision++;
    this.draft.dirty = true;
    this.emit({ durable: false });
    void this.persist().catch(() => {});
    clearTimeout(this.timer);
    if (!this.draft.incomplete)
      this.timer = setTimeout(() => void this.flush(), 600);
  }
  async checkpoint(buffer: ObjectBuffer) {
    this.draft.incomplete = true;
    this.edit(buffer);
    await this.chain;
  }
  complete(buffer: ObjectBuffer) {
    this.draft.incomplete = false;
    this.edit(buffer);
    return this.flush();
  }
  async discard() {
    if (this.draft.base || this.draft.pending)
      throw Error("pending_object_cannot_discard");
    clearTimeout(this.timer);
    await this.chain.catch(() => {});
    await this.store.remove(this.draftId);
    this.draft.dirty = false;
    this.emit({ discarded: true, durable: true, phase: "saved" });
  }
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (
      this.draft.incomplete ||
      this.state.discarded ||
      this.state.phase === "conflict"
    )
      return;
    if (this.running) return this.running;
    const run = this.send();
    this.running = run;
    await run;
    this.running = undefined;
  }
  private async send() {
    try {
      while (
        (this.draft.pending || this.draft.dirty) &&
        !this.draft.incomplete
      ) {
        if (!this.draft.pending) {
          const buffer = this.draft.buffer;
          const image = buffer.kind === "image" && !this.draft.base;
          const body = image
            ? {
                frame: buffer.geometry.frame,
                alt: buffer.geometry.alt,
                lockAspect: buffer.geometry.lockAspect,
                style: buffer.style,
              }
            : this.draft.base
              ? {
                  geometry: this.draft.buffer.geometry,
                  style: this.draft.buffer.style,
                }
              : this.draft.buffer;
          this.draft.pending = {
            operation: image ? "image" : this.draft.base ? "update" : "create",
            key: v7(),
            boardId: this.boardId,
            objectId: this.draft.base?.id,
            version: this.draft.base?.version,
            body: structuredClone(body),
            revision: this.draft.revision,
            ...(image ? { blobRef: this.draft.blobRef } : {}),
          };
        }
        const pending = structuredClone(this.draft.pending);
        await this.persist();
        this.emit({ phase: "saving" });
        const result = await this.api.write(pending);
        if (!pending.history) {
          if (this.latestCompleted) this.completed.delete(this.latestCompleted);
          this.latestCompleted = pending.key;
        }
        this.completed.set(pending.key, result);
        this.draft.base = result;
        if (result.kind === "image" && this.draft.buffer.kind === "image")
          this.draft.buffer.geometry.assetId = result.geometry.assetId;
        this.draft.pending = undefined;
        this.draft.dirty = this.draft.revision !== pending.revision;
        if (!this.draft.dirty) this.draft.buffer = bufferOf(result);
        this.commits.forEach((fn) => fn(pending, result));
        await this.persist();
        this.emit({
          phase: this.draft.dirty ? "saving" : "saved",
          error: undefined,
        });
      }
    } catch (error) {
      if (
        error instanceof ApiError &&
        [400, 403, 404, 413, 422].includes(error.status)
      ) {
        this.draft.pending = undefined;
        this.draft.dirty = true;
        await this.persist().catch(() => {});
        this.emit({ phase: "error", error });
        return;
      }
      this.emit({
        error,
        phase:
          error instanceof ApiError && [409, 412].includes(error.status)
            ? "conflict"
            : this.state.durable
              ? "offline"
              : "error",
      });
    }
  }
  async operation(
    operation: "delete" | "restore" | "update",
    body: object = {},
    history = false,
  ) {
    const order = nextCanvasOrder();
    await this.flush();
    if (
      this.draft.pending ||
      this.draft.dirty ||
      !this.draft.base ||
      this.state.phase === "conflict"
    )
      return;
    this.draft.pending = {
      operation,
      key: v7(),
      boardId: this.boardId,
      objectId: this.draft.base.id,
      version: this.draft.base.version,
      body: structuredClone(body),
      revision: this.draft.revision,
      order,
      ...(history ? { history: true } : {}),
    };
    const key = this.draft.pending.key;
    await this.flush();
    return !this.draft.pending ? this.consumeResult(key) : undefined;
  }
  async remote() {
    if (this.draft.base)
      this.comparison = await this.api.get(this.draft.base.id);
    return this.comparison;
  }
  async resolve(local: boolean) {
    const remote = local ? this.comparison : await this.remote();
    if (!remote) return;
    this.draft.base = remote;
    this.draft.pending = undefined;
    this.comparison = undefined;
    if (!local) this.draft.buffer = bufferOf(remote);
    this.draft.dirty = local;
    this.emit({
      phase: local ? "offline" : "saved",
      baseEpoch: this.state.baseEpoch + 1,
    });
    await this.persist();
    if (local) await this.flush();
  }
  async acceptRemote(remote: BoardObject, persist = true) {
    if (
      this.isDirty() ||
      this.hasPending() ||
      !this.draft.base ||
      remote.version <= this.draft.base.version
    )
      return;
    this.draft.base = remote;
    this.draft.buffer = bufferOf(remote);
    this.emit({ phase: "saved", baseEpoch: this.state.baseEpoch + 1 });
    if (persist) await this.persist();
  }
}
