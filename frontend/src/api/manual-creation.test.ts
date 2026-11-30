import { expect, it, vi } from "vitest";
import { createHttpApi } from "./http";
import { ApiError } from "./types";
import { ids } from "./seed";

it("posts manual mutations once with the human actor, preserved body and key", async () => {
  const fetcher = vi.fn<typeof fetch>(
    async (url) =>
      new Response(
        JSON.stringify(
          String(url).endsWith("/info")
            ? {
                apiVersion: "v2",
                supportedContractVersions: ["v1", "v2"],
                capabilities: ["roles.worker", "creation.direct-human"],
              }
            : { id: ids.agent, slug: "new-resource" },
        ),
        { status: String(url).endsWith("/info") ? 200 : 201 },
      ),
  );
  const creation = createHttpApi({
    baseUrl: "http://localhost/api/v1",
    fetch: fetcher,
  }).manualCreation!;
  const context = {
    mode: "manual",
    source: "direct-human",
    confirmationId: ids.task,
  } as const;
  const requests = [
    ["/agents", { name: "Lia" }],
    [
      "/teams",
      { name: "Team", leaderId: ids.agent, coordinationContext: context },
    ],
    ["/boards", { name: "Board", teamId: ids.team }],
    [
      `/boards/${ids.board}/tasks`,
      {
        title: "Task",
        authorAgentId: ids.agent,
        executorAgentId: ids.agent,
        coordinationContext: context,
        workScope: {
          projects: [{ key: "repo", name: "Repo", rootPath: "C:/work/repo" }],
        },
      },
    ],
  ] as const;
  await creation.createAgent(requests[0][1], ids.task);
  await creation.createTeam(requests[1][1], ids.task);
  await creation.createBoard(requests[2][1], ids.task);
  const [taskPath, task] = requests[3];
  await creation.createTask(
    ids.board,
    { ...task, workScope: { projects: [...task.workScope.projects] } },
    ids.task,
  );

  expect(fetcher).toHaveBeenCalledTimes(5);
  for (const [index, [path, body]] of requests.entries()) {
    const [url, init] = fetcher.mock.calls[index + 1];
    expect(url).toBe(`http://localhost/api/v2${path}`);
    expect(init).toMatchObject({ method: "POST", credentials: "omit" });
    expect(new Headers(init?.headers).get("X-Actor-Kind")).toBe("human");
    expect(new Headers(init?.headers).get("Idempotency-Key")).toBe(ids.task);
    expect(JSON.parse(String(init?.body))).toEqual(body);
  }
  expect(taskPath).toContain(ids.board);
});

it("surfaces the API error without retrying a failed mutation", async () => {
  const fetcher = vi.fn<typeof fetch>(async (url) =>
    String(url).endsWith("/info")
      ? new Response(
          '{"apiVersion":"v1","supportedContractVersions":["v1"],"capabilities":[]}',
        )
      : new Response(
          '{"code":"invalid_selection","message":"Selection unavailable"}',
          { status: 409 },
        ),
  );
  const creation = createHttpApi({ fetch: fetcher }).manualCreation!;
  const result = creation.createBoard(
    { name: "Board", teamId: ids.team },
    ids.task,
  );
  await expect(result).rejects.toBeInstanceOf(ApiError);
  await expect(result).rejects.toMatchObject({
    status: 409,
    code: "invalid_selection",
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
});
