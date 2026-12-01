import { expect, it, vi } from "vitest";
import { createHttpApi } from "./http";
it("sends manual movement as a human with exact version and idempotency headers and no summary", async () => {
  const fetcher = vi.fn(async (url: RequestInfo | URL) => new Response(JSON.stringify(String(url).endsWith("/info") ? { apiVersion: "1.0.0", supportedContractVersions: ["v2"], capabilities: ["roles.worker", "tasks.manual-move"] } : { id: "task" }), { headers: { "Content-Type": "application/json" } }));
  const api = createHttpApi({ fetch: fetcher });
  await api.moveTaskManually!("task", { statusId: "next", beforeTaskId: null }, 7, "exact-key");
  const [url, init] = fetcher.mock.calls[1] as unknown as [string, RequestInit];
  expect(url).toBe("/api/v2/tasks/task/position");
  expect(init.method).toBe("PUT");
  expect(JSON.parse(init.body as string)).toEqual({ statusId: "next", beforeTaskId: null, manual: true });
  const headers = new Headers(init.headers);
  expect(headers.get("X-Actor-Kind")).toBe("human");
  expect(headers.get("If-Match")).toBe('"7"');
  expect(headers.get("Idempotency-Key")).toBe("exact-key");
});
