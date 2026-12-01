import {nextCanvasOrder} from "../board-canvas/history-sequence";
import { v7 } from "uuid";
import { ApiError } from "@/api/types";
import type { BoardTextsApi } from "@/api/board-texts";
import {
  bufferOf,
  type TextBuffer,
  type BoardText,
  type TextWrite,
  type TextDraft,
  type Conversion,
} from "./types";
type Store = {
  save(id: string, draft: TextDraft): Promise<void>;
  remove(id: string): Promise<void>;
};
export type SaveState = {
  selectionEpoch?: number;
  baseEpoch?: number;
  discarded?: boolean;
  buffer: TextBuffer;
  base?: BoardText;
  phase: "saved" | "saving" | "offline" | "error" | "conflict";
  durable: boolean;
  error?: unknown;
  receipt?: Conversion;
};
export class TextController {
  private state: SaveState;
  private draft: TextDraft;
  private listeners = new Set<() => void>();
  private commits = new Set<
    (write: TextWrite, result: BoardText | Conversion) => void
  >();
  onCommit(fn: (write: TextWrite, result: BoardText | Conversion) => void) {
    this.commits.add(fn);
    return () => this.commits.delete(fn);
  }
  isDirty() {
    return this.draft.dirty;
  }
  pendingWrite() {
    return this.draft.pending;
  }
  resultFor(key: string) {
    return this.completed?.key === key ? this.completed.result : undefined;
  }
  private chain: Promise<unknown> = Promise.resolve();
  private running?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private composing = false;
  readonly boardId: string;
  readonly draftId: string;
  private api: BoardTextsApi;
  private store: Store;
  constructor(
    boardId: string,
    draftId: string,
    api: BoardTextsApi,
    store: Store,
    buffer: TextBuffer,
    saved?: TextDraft,
  ) {
    this.boardId = boardId;
    this.draftId = draftId;
    this.api = api;
    this.store = store;
    this.draft = saved ?? {
      format: "board-text",
      boardId,
      buffer: structuredClone(buffer),
      revision: 0,
      dirty: true,
    };
    this.state = {
      buffer: this.draft.buffer,
      base: this.draft.base,
      receipt: this.draft.receipt,
      phase: this.draft.dirty || this.draft.pending ? "offline" : "saved",
      durable: !!saved,
    };
  }
  selection: [number, number] = [0, 0];
  restoreSelection(selection?: [number, number]) {
    if (!selection) return;
    this.selection = selection;
    this.emit({ selectionEpoch: (this.state.selectionEpoch ?? 0) + 1 });
  }
  snapshot = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private emit(p: Partial<SaveState> = {}) {
    this.state = {
      ...this.state,
      ...p,
      buffer: this.draft.buffer,
      base: this.draft.base,
      receipt: this.draft.receipt,
    };
    this.listeners.forEach((f) => f());
  }
  private persistenceRevision = 0;
  private persist() {
    const persistenceRevision = ++this.persistenceRevision;
    const copy = structuredClone(this.draft);
    const run = this.chain
      .catch(() => {})
      .then(() => this.store.save(this.draftId, copy));
    this.chain = run;
    return run.then(
      () => {
        if (persistenceRevision === this.persistenceRevision)
          this.emit({ durable: true });
      },
      (e) => {
        this.emit({ durable: false, phase: "error", error: e });
        throw e;
      },
    );
  }
  locked() {
    return (
      !!this.draft.pending &&
      !["create", "update"].includes(this.draft.pending.operation)
    );
  }
  edit(buffer: TextBuffer) {
    if (this.locked() || this.state.discarded) return;
    this.draft.buffer = structuredClone(buffer);
    this.draft.revision++;
    this.draft.dirty = true;
    this.emit({ durable: false });
    void this.persist().catch(() => {});
    clearTimeout(this.timer);
    if (!this.composing) this.timer = setTimeout(() => void this.flush(), 600);
  }
  isComposing() {
    return this.composing;
  }
  composition(value: boolean) {
    this.composing = value;
    if (value) clearTimeout(this.timer);
    else {
      void this.persist().catch(() => {});
      this.timer = setTimeout(() => void this.flush(), 600);
    }
  }
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.composing || this.state.phase === "conflict") return;
    if (this.running) {
      await this.running;
      return;
    }
    this.running = this.send();
    try {
      await this.running;
    } finally {
      this.running = undefined;
    }
  }
  private completed?: { key: string; result: BoardText | Conversion };
  private async send() {
    try {
      while (this.draft.pending || this.draft.dirty) {
        if (this.composing) return;
        if (!this.draft.pending) {
          if (!this.draft.base && !this.draft.buffer.content.trim()) {
            return;
          }
          this.draft.pending = {
            key: v7(),
            revision: this.draft.revision,
            boardId: this.boardId,
            textId: this.draft.base?.id,
            version: this.draft.base?.version,
            operation: this.draft.base ? "update" : "create",
            body: structuredClone(this.draft.buffer),
          };
        }
        await this.persist();
        const pending = this.draft.pending!;
        this.emit({ phase: "saving" });
        const result = await this.api.write(pending);
        this.completed = { key: pending.key, result };
        const base = "text" in result ? result.text : result;
        this.draft.base = base;
        if ("text" in result) this.draft.receipt = result;
        this.draft.pending = undefined;
        this.draft.dirty = this.draft.revision !== pending.revision;
        if (!this.draft.dirty) this.draft.buffer = bufferOf(base);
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
        this.emit({ error, phase: "error" });
        return;
      }
      this.emit({
        error,
        phase:
          error instanceof ApiError &&
          (error.status === 409 ||
            error.status === 412 ||
            error.code === "version_conflict")
            ? "conflict"
            : this.state.durable
              ? "offline"
              : "error",
      });
    }
  }
  async operation(
    operation: TextWrite["operation"],
    body: object = {},
    history = false,
  ): Promise<Conversion | BoardText | undefined> {
    const order=nextCanvasOrder();
    await this.flush();
    if (
      this.draft.pending ||
      this.draft.dirty ||
      !this.draft.base ||
      this.state.phase === "conflict"
    )
      return;
    this.draft.pending = {
      key: v7(),
      revision: this.draft.revision,
      boardId: this.boardId,
      textId: this.draft.base.id,
      version: this.draft.base.version,
      operation,
      body,
      order,
      ...(history ? { history: true as const } : {}),
    };
    const key = this.draft.pending.key;
    await this.flush();
    return !this.draft.pending && this.completed?.key === key
      ? this.completed.result
      : undefined;
  }

  private comparison?: BoardText;
  async resolve(useLocal: boolean) {
    if (!this.draft.base) return;
    const remote = useLocal
      ? this.comparison
      : await this.api.get(this.draft.base.id);
    if (!remote) return;
    this.draft.base = remote;
    this.draft.pending = undefined;
    this.comparison = undefined;
    if (!useLocal) this.draft.buffer = bufferOf(remote);
    this.draft.dirty = useLocal;
    this.emit({
      phase: useLocal ? "offline" : "saved",
      baseEpoch: (this.state.baseEpoch ?? 0) + 1,
    });
    await this.persist();
    if (useLocal) await this.flush();
  }
  async remote() {
    if (!this.draft.base) return;
    this.comparison = await this.api.get(this.draft.base.id);
    return this.comparison;
  }
  async acceptRemote(remote: BoardText, persist = true) {
    if (
      this.draft.dirty ||
      this.draft.pending ||
      !this.draft.base ||
      remote.version <= this.draft.base.version
    )
      return;
    this.draft.base = remote;
    this.draft.buffer = bufferOf(remote);
    this.emit({ phase: "saved", baseEpoch: (this.state.baseEpoch ?? 0) + 1 });
    if (persist) await this.persist();
  }
  async finish() {
    clearTimeout(this.timer);
    if (
      !this.draft.base &&
      !this.draft.pending &&
      !this.draft.buffer.content.trim()
    ) {
      await this.chain.catch(() => {});
      await this.store.remove(this.draftId);
      this.draft.dirty = false;
      this.emit({ discarded: true, durable: true, phase: "saved" });
      return;
    }
    await this.flush();
  }
  async acknowledgePlacement() {
    delete this.draft.receipt;
    await this.persist();
    this.emit();
  }
  hasPending() {
    return !!this.draft.pending;
  }
}
