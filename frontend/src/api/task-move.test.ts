import { expect, it, vi } from "vitest";
import { createHttpApi } from "./http";
import type { ManualTaskMove } from "./types";
it.each(["legacy", "mixed"] as const)("sends %s manual movement as a human with exact version and anchor", async mode => {
  const fetcher = vi.fn(async (url: RequestInfo | URL) => new Response(JSON.stringify(String(url).endsWith("/info") ? { apiVersion: "1.0.0", supportedContractVersions: ["v2"], capabilities: ["roles.worker", "tasks.manual-move"] } : { id: "task" }), { headers: { "Content-Type": "application/json" } }));
  const api = createHttpApi({ fetch: fetcher });
  const input: ManualTaskMove = mode === "legacy" ? { statusId: "next", beforeTaskId: null } : { statusId: "next", beforeCardId: "note-anchor" };
  await api.moveTaskManually!("task", input, 7, "exact-key");
  const [url, init] = fetcher.mock.calls[1] as unknown as [string, RequestInit];
  expect(url).toBe("/api/v2/tasks/task/position");
  expect(init.method).toBe("PUT");
  expect(JSON.parse(init.body as string)).toEqual({ ...input, manual: true });
  const headers = new Headers(init.headers);
  expect(headers.get("X-Actor-Kind")).toBe("human");
  expect(headers.get("If-Match")).toBe('"7"');
  expect(headers.get("Idempotency-Key")).toBe("exact-key");
});
