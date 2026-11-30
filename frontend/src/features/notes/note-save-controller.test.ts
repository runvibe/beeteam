import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/types";
import type { Note } from "@/api/notes";
import {
  createNoteSaveController,
  noteValidation,
  type NoteDraft,
  type NoteDraftStore,
  type NoteMutation,
} from "./note-save-controller";

const base: Note = {
  id: "note",
  boardId: "board",
  statusId: "column",
  title: "Original",
  content: "first",
  contentFormat: "markdown",
  position: "a",
  createdBy: { actorKind: "human", actorId: null },
  version: 1,
  createdAt: "",
  updatedAt: "",
  archivedAt: null,
  deletedAt: null,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
function fixture(note: Note | null = base) {
  const drafts = new Map<string, NoteDraft>();
  const store: NoteDraftStore = {
    load: async (id) => structuredClone(drafts.get(id) ?? null),
    save: async (id, value) => {
      drafts.set(id, structuredClone(value));
    },
    remove: async (id) => {
      drafts.delete(id);
    },
  };
  let version = note?.version ?? 0;
  const send = vi.fn(async (mutation: NoteMutation): Promise<Note> => {
    if (mutation.operation === "delete")
      return { ...base, version: ++version, deletedAt: "deleted" };
    return { ...base, ...mutation.payload, version: ++version };
  });
  const get = vi.fn(async () => ({
    ...base,
    title: "Remote",
    content: "remote",
    version: version + 1,
  }));
  const options = {
    initial: note,
    boardId: "board",
    statusId: "column",
    draftId: "draft",
    untitled: "Untitled",
    store,
    send,
    get,
    key: vi.fn(() => "stable-key"),
  };
  return { drafts, store, options, send, get };
}

describe("note autosave", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("never creates an empty draft and waits 800ms after composition ends", async () => {
    const f = fixture(null);
    const controller = await createNoteSaveController(f.options);
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.send).not.toHaveBeenCalled();
    controller.setComposing(true);
    controller.edit({ content: "🐝" });
    await vi.advanceTimersByTimeAsync(3000);
    expect(f.send).not.toHaveBeenCalled();
    controller.setComposing(false);
    await vi.advanceTimersByTimeAsync(799);
    expect(f.send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.send.mock.calls[0][0]).toMatchObject({
      operation: "create",
      payload: { title: "Untitled", content: "🐝" },
    });
    expect(controller.getSnapshot().phase).toBe("saved");
  });

  it("coalesces writes without an old acknowledgement marking new text saved", async () => {
    const f = fixture();
    const slow = deferred<Note>();
    f.send.mockImplementationOnce(() => slow.promise);
    const controller = await createNoteSaveController(f.options);
    controller.edit({ content: "version two" });
    await vi.advanceTimersByTimeAsync(800);
    controller.edit({ content: "version three" });
    controller.edit({ content: "version four" });
    await vi.advanceTimersByTimeAsync(799);
    slow.resolve({ ...base, content: "version two", version: 2 });
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot()).toMatchObject({
      phase: "unsaved",
      buffer: { content: "version four" },
    });
    expect(f.send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.send.mock.calls[1][0]).toMatchObject({
      operation: "update",
      expectedVersion: 2,
      payload: { content: "version four" },
    });
    expect(controller.getSnapshot().phase).toBe("saved");
  });

  it("replays a timed-out create after remount, then sends the later draft", async () => {
    const f = fixture(null);
    f.send.mockRejectedValueOnce(new ApiError(0, "network_error", "timeout"));
    let controller = await createNoteSaveController(f.options);
    controller.edit({ title: "first" });
    await controller.flush();
    const original = f.send.mock.calls[0][0];
    controller.edit({ content: "latest" });
    await controller.storageIdle();
    controller.dispose();
    controller = await createNoteSaveController(f.options);
    await controller.retryPending();
    await vi.advanceTimersByTimeAsync(800);
    expect(f.send.mock.calls.map(([mutation]) => mutation.operation)).toEqual([
      "create",
      "create",
      "update",
    ]);
    expect(f.send.mock.calls[1][0]).toEqual(original);
    expect(f.send.mock.calls[2][0]).toMatchObject({
      operation: "update",
      noteId: "note",
      payload: { content: "latest" },
    });
    expect(await f.store.load("draft")).toMatchObject({
      creationReceipt: true,
      operationOnly: true,
      buffer: { content: "" },
    });
  });

  it("retains the exact unresolved envelope when discarding later edits", async () => {
    const f = fixture(null);
    f.send.mockRejectedValueOnce(new ApiError(503, "unavailable", "unknown"));
    const controller = await createNoteSaveController(f.options);
    controller.edit({ title: "sent" });
    await controller.flush();
    controller.edit({ title: "unsent" });
    await controller.discard();
    const stored = await f.store.load("draft");
    expect(stored?.pending).toEqual(f.send.mock.calls[0][0]);
    expect(stored?.buffer.title).toBe("sent");
    expect(controller.getSnapshot().phase).toBe("error");
  });

  it("pauses on version conflict and reapplies reviewed content only on request", async () => {
    const f = fixture();
    f.send.mockRejectedValueOnce(
      new ApiError(412, "version_conflict", "changed"),
    );
    const controller = await createNoteSaveController(f.options);
    controller.edit({ content: "local" });
    await controller.flush();
    await vi.advanceTimersByTimeAsync(5000);
    expect(controller.getSnapshot().server?.content).toBe("remote");
    expect(f.send).toHaveBeenCalledTimes(1);
    controller.review();
    controller.edit({ content: "combined" });
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.send).toHaveBeenCalledTimes(1);
    await controller.resolveConflict("draft");
    expect(f.send.mock.calls[1][0]).toMatchObject({
      operation: "update",
      expectedVersion: 2,
      payload: { content: "combined" },
    });
  });

  it("keeps the draft when a remote deletion returns 404 without creating another note", async () => {
    const f = fixture();
    f.send.mockRejectedValueOnce(new ApiError(404, "not_found", "deleted"));
    const controller = await createNoteSaveController(f.options);
    controller.edit({ content: "recover me" });
    await controller.flush();
    await vi.advanceTimersByTimeAsync(1000);
    expect(controller.getSnapshot()).toMatchObject({
      phase: "missing",
      buffer: { content: "recover me" },
    });
    expect(f.send).toHaveBeenCalledTimes(1);
    expect((await f.store.load("draft"))?.buffer.content).toBe("recover me");
  });

  it("requires a comparison for recovered drafts based on a different version", async () => {
    const f = fixture();
    const first = await createNoteSaveController(f.options);
    first.edit({ content: "local" });
    await first.storageIdle();
    first.dispose();
    const second = await createNoteSaveController({
      ...f.options,
      initial: { ...base, content: "remote", version: 2 },
    });
    expect(second.getSnapshot()).toMatchObject({
      phase: "conflict",
      server: { content: "remote" },
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.send).not.toHaveBeenCalled();
  });

  it("does not claim recovery when storage is unavailable", async () => {
    const f = fixture();
    f.store.save = async () => {
      throw Error("forbidden");
    };
    f.send.mockRejectedValueOnce(new ApiError(0, "network_error", "offline"));
    const controller = await createNoteSaveController(f.options);
    controller.edit({ content: "in memory" });
    await controller.flush();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "error",
      durable: false,
      storageUnavailable: true,
      buffer: { content: "in memory" },
    });
  });

  it("sends no request when the pending envelope write fails, then recovers the unsent draft", async () => {
    const f = fixture(null);
    const save = f.store.save;
    f.store.save = (id, value) =>
      value.pending ? Promise.reject(new Error("quota")) : save(id, value);
    const first = await createNoteSaveController(f.options);
    first.edit({ content: "Durably saved before the quota changed" });
    await first.storageIdle();
    await first.flush();
    expect(f.send).not.toHaveBeenCalled();
    expect((await f.store.load("draft"))?.pending).toBeUndefined();
    expect(first.getSnapshot()).toMatchObject({
      storageUnavailable: true,
      durable: true,
      pending: null,
    });
    first.dispose();

    f.store.save = save;
    const reopened = await createNoteSaveController(f.options);
    await reopened.flush();
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.send.mock.calls[0][0]).toMatchObject({
      key: f.options.draftId,
      payload: { content: "Durably saved before the quota changed" },
    });
  });
  it("allows explicit discard when an unsent envelope could not be written", async () => {
    const f = fixture();
    f.store.save = async () => {
      throw Error("storage denied");
    };
    f.store.remove = async () => {
      throw Error("storage denied");
    };
    const controller = await createNoteSaveController(f.options);
    controller.edit({ content: "unsent" });
    await controller.flush();
    expect(f.send).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toMatchObject({
      dirty: true,
      pending: null,
      storageUnavailable: true,
    });
    await controller.discard();
    expect(controller.getSnapshot()).toMatchObject({
      dirty: false,
      pending: null,
      buffer: { content: base.content },
    });
  });

  it.each([true, false])(
    "keeps a durable draft after a denied removal and does not submit it after reopen (existing: %s)",
    async (existing) => {
      const f = fixture(existing ? base : null);
      const save = f.store.save;
      const remove = f.store.remove;
      const first = await createNoteSaveController(f.options);
      first.edit({ content: "Stored before the device lost access" });
      await first.storageIdle();
      expect((await f.store.load("draft"))?.buffer.content).toBe(
        "Stored before the device lost access",
      );

      f.store.save = async () => {
        throw Error("storage denied");
      };
      f.store.remove = async () => {
        throw Error("storage denied");
      };
      await first.flush();
      expect(f.send).not.toHaveBeenCalled();
      expect(await first.discard()).toBe(false);
      expect(first.getSnapshot()).toMatchObject({
        dirty: true,
        durable: true,
        discardFailed: true,
      });
      first.dispose();

      f.store.save = save;
      f.store.remove = remove;
      const reopened = await createNoteSaveController(f.options);
      await vi.advanceTimersByTimeAsync(2000);
      expect(f.send).not.toHaveBeenCalled();
      expect(reopened.getSnapshot().buffer.content).toBe(
        "Stored before the device lost access",
      );
      await reopened.flush();
      expect(f.send).toHaveBeenCalledTimes(1);
    },
  );
  it("keeps an uncertain envelope if its storage refresh fails during retry", async () => {
    const f = fixture();
    const controller = await createNoteSaveController(f.options);
    f.send.mockRejectedValueOnce(new ApiError(0, "network_error", "unknown"));
    controller.edit({ content: "may be committed" });
    await controller.flush();
    const original = controller.getSnapshot().pending;
    f.store.save = async () => {
      throw Error("storage denied");
    };
    await controller.retryPending();
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toMatchObject({
      pending: original,
      storageUnavailable: true,
    });
  });
  it("uses the draft ID as the stable create key and recovers the created note from that URL", async () => {
    const f = fixture(null);
    const controller = await createNoteSaveController(f.options);
    controller.edit({ title: "Created once" });
    await controller.flush();
    expect(f.send.mock.calls[0][0].key).toBe(f.options.draftId);
    expect(await f.store.load("draft")).toMatchObject({
      noteId: "note",
      creationReceipt: true,
      operationOnly: true,
      buffer: { content: "" },
    });
  });

  it("freezes editing after a lost delete response and replays even if GET returns 404", async () => {
    const f = fixture();
    const first = await createNoteSaveController(f.options);
    f.send.mockRejectedValueOnce(
      new ApiError(0, "network_error", "lost response"),
    );
    await first.lifecycle({ operation: "delete" });
    const envelope = f.send.mock.calls[0][0];
    first.edit({ content: "must remain read-only" });
    expect(first.getSnapshot().buffer.content).toBe(base.content);
    first.dispose();
    const reopened = await createNoteSaveController({
      ...f.options,
      initial: null,
      noteId: base.id,
      initialError: new ApiError(404, "not_found", "deleted"),
    });
    await reopened.retryPending();
    expect(f.send.mock.calls[1][0]).toEqual(envelope);
    expect(reopened.getSnapshot()).toMatchObject({
      phase: "missing",
      pending: null,
      dirty: false,
    });
  });

  it("retains any previously stored text newer than an acknowledged delete", async () => {
    const f = fixture();
    await f.store.save("draft", {
      noteId: base.id,
      boardId: base.boardId,
      baseVersion: 1,
      revision: 2,
      buffer: {
        title: base.title,
        content: "locally newer",
        statusId: base.statusId,
      },
      pending: {
        operation: "delete",
        noteId: base.id,
        expectedVersion: 1,
        revision: 1,
        key: "key",
      },
    });
    const controller = await createNoteSaveController(f.options);
    await controller.retryPending();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "missing",
      dirty: true,
      pending: null,
      buffer: { content: "locally newer" },
    });
    expect(await f.store.load("draft")).toMatchObject({
      buffer: { content: "locally newer" },
    });
  });
  it("counts Unicode title scalars and UTF-8 bytes separately without truncation", () => {
    expect(
      noteValidation({ title: "🐝".repeat(256), content: "🐝".repeat(65536) }),
    ).toBeNull();
    expect(noteValidation({ title: "🐝".repeat(257), content: "" })).toBe(
      "titleLimit",
    );
    expect(
      noteValidation({ title: "", content: "🐝".repeat(65536) + "a" }),
    ).toBe("contentLimit");
    expect(noteValidation({ title: "", content: "left\u0000right" })).toBe(
      "nullCharacter",
    );
  });
});
