import { beforeEach, expect, it, vi } from "vitest";
import { performConversationLifecycle } from "./conversation-lifecycle-mutations";
import type {
  ManagedAgentApi,
  ManagedConversation,
} from "@/api/managed-agents";
beforeEach(() => sessionStorage.clear());
const row = { id: "conversation", version: 3 } as ManagedConversation;
it("reuses the same version and key after an uncertain result and a remount", async () => {
  const archiveConversation = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ ...row, version: 4 });
  const api = {
    scope: "http://localhost:1/api/v2",
    archiveConversation,
  } as unknown as ManagedAgentApi;
  await expect(
    performConversationLifecycle(api, "archive", row),
  ).rejects.toThrow("offline");
  await performConversationLifecycle({ ...api }, "archive", {
    ...row,
    version: 9,
  });
  expect(archiveConversation.mock.calls[1]).toEqual(
    archiveConversation.mock.calls[0],
  );
  expect(archiveConversation.mock.calls[1][1]).toBe(3);
});
it("keeps mutation identity scoped to the originating endpoint", async () => {
  const archiveConversation = vi.fn().mockRejectedValue(new Error("offline"));
  const api = {
    scope: "http://localhost:1/api/v2",
    archiveConversation,
  } as unknown as ManagedAgentApi;
  await expect(
    performConversationLifecycle(api, "archive", row),
  ).rejects.toThrow();
  await expect(
    performConversationLifecycle(
      { ...api, scope: "http://localhost:2/api/v2" },
      "archive",
      row,
    ),
  ).rejects.toThrow();
  expect(archiveConversation.mock.calls[0][2]).not.toBe(
    archiveConversation.mock.calls[1][2],
  );
});

it("resolves an uncertain attempt when replay-first backend rejects its old version", async () => {
  const { ApiError } = await import("@/api/types");
  const archiveConversation = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockRejectedValueOnce(new ApiError(412, "version_conflict", "Changed"))
    .mockResolvedValue({ ...row, version: 10 });
  const api = {
    scope: "resolve",
    archiveConversation,
  } as unknown as ManagedAgentApi;
  await expect(
    performConversationLifecycle(api, "archive", row),
  ).rejects.toThrow();
  await expect(
    performConversationLifecycle(api, "archive", { ...row, version: 9 }),
  ).rejects.toThrow();
  await performConversationLifecycle(api, "archive", { ...row, version: 9 });
  expect(archiveConversation.mock.calls[1]).toEqual(
    archiveConversation.mock.calls[0],
  );
  expect(archiveConversation.mock.calls[2][1]).toBe(9);
  expect(archiveConversation.mock.calls[2][2]).not.toBe(
    archiveConversation.mock.calls[0][2],
  );
});
