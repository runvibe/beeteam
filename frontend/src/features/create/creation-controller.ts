import { v7 } from "uuid";
import type {
  CreateAgent,
  CreateBoard,
  CreateTask,
  CreateTeam,
} from "@/api/manual-creation";
import { ApiError } from "@/api/types";

export type RecordKind = "agent" | "team" | "board" | "task";
export type CreationDraftKind = RecordKind | "note";
export type CreationKind = "agents" | "teams" | "boards" | "tasks" | "notes";
export type DestinationField =
  | "leaderId"
  | "workerIds"
  | "teamId"
  | "boardId"
  | "authorAgentId"
  | "executorAgentId";
export type ParentDraft = {
  kind: Exclude<CreationDraftKind, "agent">;
  id: string;
  field: DestinationField;
};
export type ChildDraft = {
  kind: RecordKind;
  id: string;
  field: DestinationField;
};

export type CreationCommand =
  | {
      operation: "createAgent";
      params: Record<string, never>;
      body: CreateAgent;
    }
  | { operation: "createTeam"; params: Record<string, never>; body: CreateTeam }
  | {
      operation: "createBoard";
      params: Record<string, never>;
      body: CreateBoard;
    }
  | { operation: "createTask"; params: { boardId: string }; body: CreateTask };
export type CreationEnvelope = CreationCommand & {
  actor: { kind: "human" };
  idempotencyKey: string;
};
export type CreationReceipt =
  | { kind: "agents" | "teams" | "tasks"; id: string; slug: string }
  | { kind: "boards"; id: string };

export interface DraftStore {
  load<T>(kind: CreationDraftKind, id: string): Promise<T | null>;
  save<T>(kind: CreationDraftKind, id: string, value: T): Promise<void>;
  remove(kind: CreationDraftKind, id: string): Promise<void>;
}

type DraftPhase =
  "editing" | "validating" | "sending" | "uncertain" | "rejected" | "completed";
export type CreationError = { message: string; code: string; status: number };
export type CreationDraft<Fields> = {
  closed?: false;
  fields: Fields;
  dirty: boolean;
  phase: DraftPhase;
  origin?: string | null;
  parent?: ParentDraft;
  child?: ChildDraft;
  envelope?: CreationEnvelope;
  receipt?: CreationReceipt;
  error?: CreationError;
  storageError?: boolean;
};
type ClosedCreation = {
  closed: true;
  fields: { kind: CreationDraftKind };
  phase: "completed";
  receipt: CreationReceipt;
};
type StoredCreation<Fields> = CreationDraft<Fields> | ClosedCreation;

const unknownOutcome = (error: unknown) =>
  !(error instanceof ApiError) ||
  error.status === 0 ||
  error.status === 408 ||
  error.status >= 500 ||
  (error.status >= 200 && error.status < 300);

const flights = new WeakMap<DraftStore, Map<string, Promise<void>>>();

export class CreationController<Fields> {
  private readonly store: DraftStore;
  private readonly send: (
    envelope: CreationEnvelope,
  ) => Promise<CreationReceipt>;
  private readonly kind: CreationDraftKind;
  private readonly id: string;
  private readonly initialFields: Fields;
  private draft: CreationDraft<Fields>;
  private readonly listeners = new Set<() => void>();
  private writes = Promise.resolve();
  private opened = false;
  private opening?: Promise<boolean>;
  private inFlight?: Promise<void>;
  restored = false;

  constructor(
    store: DraftStore,
    send: (envelope: CreationEnvelope) => Promise<CreationReceipt>,
    kind: CreationDraftKind,
    id: string,
    initialFields: Fields,
    parent?: ParentDraft,
    origin?: string | null,
  ) {
    this.store = store;
    this.send = send;
    this.kind = kind;
    this.id = id;
    this.initialFields = initialFields;
    this.draft = {
      fields: initialFields,
      phase: "editing",
      dirty: false,
      parent,
      origin,
    };
  }

  getSnapshot = () => this.draft;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  open() {
    if (this.opened) return Promise.resolve(true);
    this.opening ??= this.store
      .load<StoredCreation<Fields>>(this.kind, this.id)
      .then((saved) => {
        this.opened = true;
        if (saved) this.restore(saved);
        return true;
      })
      .catch(() => {
        this.opening = undefined;
        this.set({ ...this.draft, storageError: true });
        return false;
      });
    return this.opening;
  }

  update(fields: Fields, dirty = true) {
    if (!this.editable || this.inFlight || this.otherFlight)
      return Promise.resolve(false);
    const next = {
      ...this.draft,
      fields,
      phase: "editing" as const,
      dirty,
      error: undefined,
    };
    this.set(next);
    if (!this.opened) return Promise.resolve(false);
    return this.save(next, true);
  }

  async prepareChild(child: ChildDraft) {
    if (!this.opened || !this.editable || this.inFlight || this.otherFlight)
      return false;
    const next = { ...this.draft, child };
    this.set(next);
    return this.save(next, true);
  }

  submit(
    build: (
      confirmationId: string,
    ) => CreationCommand | null | Promise<CreationCommand | null>,
  ): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!this.editable) return Promise.resolve();
    return this.run(async () => {
      if (!(await this.open())) return;
      await this.writes;
      if (!(await this.refreshSubmission()) || !this.editable) return;
      this.set({ ...this.draft, phase: "validating", error: undefined });
      try {
        const command = await build(v7());
        if (!command) {
          this.set({ ...this.draft, phase: "editing" });
          return;
        }
        await this.sendEnvelope({
          ...structuredClone(command),
          actor: { kind: "human" },
          idempotencyKey: v7(),
        });
      } catch (error) {
        this.set({
          ...this.draft,
          phase: "rejected",
          error: this.errorDetails(error),
        });
      }
    });
  }

  retry(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (this.draft.phase !== "uncertain" || !this.draft.envelope)
      return Promise.resolve();
    return this.run(async () => {
      await this.writes;
      try {
        const latest = await this.store.load<StoredCreation<Fields>>(
          this.kind,
          this.id,
        );
        if (latest) this.restore(latest);
        if (
          latest &&
          latest.closed !== true &&
          this.draft.phase === "uncertain" &&
          this.draft.envelope
        )
          await this.sendEnvelope(this.draft.envelope);
      } catch {
        this.set({ ...this.draft, storageError: true });
      }
    });
  }

  async keep() {
    if (!(await this.open())) return false;
    if (this.draft.envelope || this.draft.receipt) {
      await this.writes;
      return !this.draft.storageError;
    }
    const current = this.draft;
    const kept = await this.save(
      current.phase === "validating"
        ? { ...current, phase: "editing" }
        : current,
      true,
    );
    return kept || !!this.draft.envelope || !!this.draft.receipt;
  }

  async discard() {
    if (
      !this.opened ||
      this.inFlight ||
      this.otherFlight ||
      !this.editable ||
      this.draft.envelope
    )
      return false;
    await this.writes;
    if (
      !(await this.refreshSubmission()) ||
      !this.editable ||
      this.inFlight ||
      this.otherFlight
    )
      return false;
    try {
      await this.store.remove(this.kind, this.id);
      return true;
    } catch {
      this.set({ ...this.draft, storageError: true });
      return false;
    }
  }

  closeReceipt() {
    const receipt = this.draft.receipt;
    if (!receipt || this.draft.phase !== "completed")
      return Promise.resolve(false);
    const closed: ClosedCreation = {
      closed: true,
      fields: { kind: this.kind },
      phase: "completed",
      receipt,
    };
    return this.save(closed);
  }

  settle = async () => {
    await this.inFlight;
    await this.writes;
  };

  private get identity() {
    return `${this.kind}:${this.id}`;
  }
  private get otherFlight() {
    const flight = flights.get(this.store)?.get(this.identity);
    return !!flight && flight !== this.inFlight;
  }

  private get editable() {
    return this.draft.phase === "editing" || this.draft.phase === "rejected";
  }

  private set(next: CreationDraft<Fields>) {
    this.draft = next;
    for (const listener of this.listeners) listener();
  }

  private restore(saved: StoredCreation<Fields>) {
    this.restored = true;
    if (saved.closed === true) {
      this.set({
        fields: this.initialFields,
        phase: "completed",
        dirty: false,
        receipt: saved.receipt,
      });
      return;
    }
    const phase =
      saved.envelope && saved.phase !== "completed" ? "uncertain" : saved.phase;
    this.set({ ...saved, phase });
  }

  private async refreshSubmission() {
    try {
      const latest = await this.store.load<StoredCreation<Fields>>(
        this.kind,
        this.id,
      );
      if (
        latest &&
        (latest.receipt || (latest.closed !== true && latest.envelope))
      )
        this.restore(latest);
      return true;
    } catch {
      this.set({ ...this.draft, storageError: true });
      return false;
    }
  }

  private save(next: StoredCreation<Fields>, protectSubmission = false) {
    // Serialize pending form saves before persisting a submission or discarding.
    const write = this.writes.then(async () => {
      try {
        if (protectSubmission) {
          if (this.otherFlight) return false;
          const latest = await this.store.load<StoredCreation<Fields>>(
            this.kind,
            this.id,
          );
          if (
            latest &&
            (latest.receipt || (latest.closed !== true && latest.envelope))
          ) {
            this.restore(latest);
            return false;
          }
          if (this.otherFlight) return false;
        }
        await this.store.save(
          this.kind,
          this.id,
          next.closed === true
            ? next
            : {
                ...next,
                storageError: undefined,
              },
        );
        if (next.closed !== true && this.draft === next && next.storageError)
          this.set({ ...next, storageError: false });
        return true;
      } catch {
        if (this.draft === next) this.set({ ...next, storageError: true });
        return false;
      }
    });
    this.writes = write.then(() => undefined);
    return write;
  }

  private run(work: () => Promise<void>) {
    let pending = flights.get(this.store);
    if (!pending) {
      pending = new Map();
      flights.set(this.store, pending);
    }
    const identity = this.identity;
    const earlier = pending.get(identity);
    const active = (
      earlier
        ? earlier.then(async () => {
            try {
              const latest = await this.store.load<StoredCreation<Fields>>(
                this.kind,
                this.id,
              );
              if (latest) this.restore(latest);
            } catch {
              this.set({ ...this.draft, storageError: true });
            }
          })
        : Promise.resolve().then(work)
    ).finally(() => {
      this.inFlight = undefined;
      if (pending.get(identity) === active) pending.delete(identity);
    });
    this.inFlight = active;
    if (!earlier) pending.set(identity, active);
    return active;
  }

  private errorDetails(error: unknown): CreationError {
    return error instanceof ApiError
      ? { code: error.code, status: error.status, message: error.message }
      : { code: "unknown", status: 0, message: "" };
  }

  private async sendEnvelope(envelope: CreationEnvelope) {
    const previous = this.draft;
    const sending = {
      ...previous,
      envelope,
      phase: "sending" as const,
      error: undefined,
    };
    this.set(sending);
    if (!(await this.save(sending))) {
      this.set({
        ...previous,
        phase: previous.envelope ? "uncertain" : "editing",
        storageError: true,
      });
      return;
    }

    try {
      const receipt = await this.send(structuredClone(envelope));
      const completed = {
        ...sending,
        receipt,
        phase: "completed" as const,
        dirty: false,
      };
      // Persist the receipt before allowing handoff so a late completion can be recovered.
      if (await this.save(completed))
        this.set({ ...completed, storageError: false });
      else this.set({ ...sending, phase: "uncertain", storageError: true });
    } catch (error) {
      const uncertain =
        unknownOutcome(error) ||
        (!!previous.envelope &&
          error instanceof ApiError &&
          ["http_error", "frontend_api_version_mismatch"].includes(error.code));
      const next: CreationDraft<Fields> = {
        ...sending,
        phase: uncertain ? "uncertain" : "rejected",
        envelope: uncertain ? envelope : undefined,
        error: this.errorDetails(error),
      };
      this.set(next);
      if (!(await this.save(next)) && !uncertain)
        this.set({ ...sending, phase: "uncertain", storageError: true });
    }
  }
}
