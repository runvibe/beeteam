import { expect, it, vi } from "vitest";
import { ApiError } from "@/api/types";
import { CreationController, type DraftStore } from "./creation-controller";

const command = {
  operation: "createAgent",
  params: {},
  body: { name: "Lia" },
} as const;
const receipt = { kind: "agents", id: "agent-id", slug: "lia" } as const;
function memoryStore() {
  const records = new Map<string, unknown>();
  const saved: DraftStore = {
    load: async <T>(kind: string, id: string) =>
      (structuredClone(records.get(kind + id)) ?? null) as T | null,
    save: async (kind, id, value) => {
      records.set(kind + id, structuredClone(value));
    },
    remove: async (kind, id) => {
      records.delete(kind + id);
    },
  };
  return saved;
}

it("persists the original envelope before one request, even for two clicks", async () => {
  const store = memoryStore();
  const send = vi.fn(async (envelope) => {
    expect(await store.load("agent", "draft")).toMatchObject({ envelope });
    return receipt;
  });
  const controller = new CreationController(store, send, "agent", "draft", {
    name: "",
  });
  await controller.open();
  const first = controller.submit(() => command);
  const second = controller.submit(() => command);
  expect(second).toBe(first);
  await first;
  expect(send).toHaveBeenCalledTimes(1);
  expect(controller.getSnapshot()).toMatchObject({
    phase: "completed",
    receipt,
  });
});

it("replays a lost response after reopening with the same body and key", async () => {
  const store = memoryStore();
  const send = vi
    .fn()
    .mockRejectedValueOnce(new ApiError(0, "network_error", "response lost"))
    .mockResolvedValueOnce(receipt);
  const controller = new CreationController(store, send, "agent", "draft", {
    name: "",
  });
  await controller.open();
  await controller.update({ name: "Lia" });
  await controller.submit(() => command);
  expect(controller.getSnapshot().phase).toBe("uncertain");
  expect(await controller.discard()).toBe(false);

  const reopened = new CreationController(store, send, "agent", "draft", {
    name: "",
  });
  await reopened.open();
  expect(reopened.getSnapshot()).toMatchObject({
    phase: "uncertain",
    fields: { name: "Lia" },
  });
  await reopened.retry();
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  expect(reopened.getSnapshot().receipt).toEqual(receipt);
});

it("keeps the draft editable after a definitive rejection and generates a new key", async () => {
  const store = memoryStore();
  const send = vi
    .fn()
    .mockRejectedValueOnce(
      new ApiError(409, "invalid_status", "Column changed"),
    )
    .mockResolvedValueOnce(receipt);
  const controller = new CreationController(store, send, "agent", "draft", {
    name: "",
  });
  await controller.open();
  await controller.submit(() => command);
  expect(controller.getSnapshot()).toMatchObject({ phase: "rejected" });
  await controller.update({ name: "Maya" });
  await controller.submit(() => ({ ...command, body: { name: "Maya" } }));
  expect(send.mock.calls[1][0]).toMatchObject({ body: { name: "Maya" } });
  expect(send.mock.calls[1][0].idempotencyKey).not.toBe(
    send.mock.calls[0][0].idempotencyKey,
  );
});

it("retains inputs in memory and blocks sending when the envelope cannot be saved", async () => {
  const store = memoryStore();
  const send = vi.fn(async () => receipt);
  const controller = new CreationController(store, send, "agent", "draft", {
    name: "",
  });
  await controller.open();
  store.save = async () => {
    throw Error("disk unavailable");
  };
  await controller.update({ name: "Lia" });
  await controller.submit(() => command);
  expect(controller.getSnapshot()).toMatchObject({
    phase: "editing",
    storageError: true,
    fields: { name: "Lia" },
  });
  expect(send).not.toHaveBeenCalled();
});

it("reuses a confirmed in-flight request when the same draft remounts before the write returns", async () => {
  const store = memoryStore();
  const [sendResponse, finish] = deferred<typeof receipt>();
  const send = vi.fn(() => sendResponse);
  const controller = new CreationController(store, send, "agent", "draft", {
    name: "",
  });
  const reopened = new CreationController(store, send, "agent", "draft", {
    name: "",
  });
  await Promise.all([controller.open(), reopened.open()]);
  const first = controller.submit(() => command);
  const second = reopened.submit(() => command);
  finish(receipt);
  await Promise.all([first, second]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(reopened.getSnapshot()).toMatchObject({ phase: "completed", receipt });
});

it("adopts the durable result when a remount clicked after the original validation and send", async () => {
  const store = memoryStore();
  const [started, start] = deferred<void>();
  const [validation, finish] = deferred<typeof command>();
  const send = vi.fn(async () => receipt);
  const original = new CreationController(store, send, "agent", "draft", {
    name: "",
  });
  await original.open();
  await original.update({ name: "Lia" });
  const submission = original.submit(() => {
    start(undefined);
    return validation;
  });
  await started;
  const reopened = new CreationController(store, send, "agent", "draft", {
    name: "",
  });
  await reopened.open();
  finish(command);
  await submission;
  const build = vi.fn(() => command);
  await reopened.submit(build);
  expect(send).toHaveBeenCalledTimes(1);
  expect(build).not.toHaveBeenCalled();
  expect(reopened.getSnapshot()).toMatchObject({ phase: "completed", receipt });
});

it("protects the durable receipt from an edit or discard in a stale view", async () => {
  const store = memoryStore();
  const send = vi.fn(async () => receipt);
  const original = new CreationController(store, send, "agent", "draft", {
    name: "",
  });
  const stale = new CreationController(store, send, "agent", "draft", {
    name: "",
  });
  await Promise.all([original.open(), stale.open()]);
  await original.update({ name: "Lia" });
  await original.submit(() => command);
  expect(await original.closeReceipt()).toBe(true);
  expect(await stale.update({ name: "Maya" })).toBe(false);
  expect(await stale.discard()).toBe(false);
  expect(await store.load("agent", "draft")).toMatchObject({
    closed: true,
    phase: "completed",
    receipt,
  });
});

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return [promise, resolve] as const;
}
