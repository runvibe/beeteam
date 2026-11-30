import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { ApiProvider } from "@/api/context";
import { createMockApi } from "@/api/mock";
import { ids, makeSeed, uuid } from "@/api/seed";
import { setLocalePreference } from "@/i18n";
import { currentUrl, useLocation } from "@/routing/location";
import { CreatePage, type CreationKind } from "./create-page";
import type { CreationStore } from "./creation-draft-store";
import type { BeeApi } from "@/api/types";
import { ApiError } from "@/api/types";
import { summarizeDraft } from "@/state/local-drafts";
import { initialFields } from "./creation-fields";

function memoryStore(): CreationStore {
  const rows = new Map<string, { id: string; value: unknown }>();
  return {
    async load<T>(kind: string, id: string) {
      return (structuredClone(rows.get(kind + id)?.value) ?? null) as T | null;
    },
    async save(kind, id, value) {
      rows.set(kind + id, { id, value: structuredClone(value) });
    },
    async remove(kind, id) {
      rows.delete(kind + id);
    },
    async list(kind) {
      return [...rows.entries()]
        .filter(([key]) => key.startsWith(kind))
        .map(([, { id, value }]) =>
          summarizeDraft(id, { format: "manual-creation", value }),
        );
    },
  };
}
function start(
  path: string,
  api: BeeApi,
  store = memoryStore(),
  alongside?: ReactNode,
) {
  setLocalePreference("en");
  history.replaceState(null, "", path);
  function Routes() {
    const url = useLocation();
    const kind = /^\/create\/(agents|teams|boards|tasks|notes)\/?(?:\?|$)/.exec(
      url,
    )?.[1] as CreationKind | undefined;
    return kind ? (
      <CreatePage kind={kind} store={store} />
    ) : (
      <div data-testid="destination">{url}</div>
    );
  }
  render(
    <ApiProvider api={api}>
      <Routes />
      {alongside}
    </ApiProvider>,
  );
  return userEvent.setup();
}

it("opens the created resource from a creation route with a trailing slash", async () => {
  const api = createMockApi({ delay: 0 });
  const store = memoryStore();
  const user = start(
    `/app/create/agents/?draftId=${ids.task}&from=%2Fagents`,
    api,
    store,
  );
  await user.type(await screen.findByLabelText("Name"), "From trailing slash");
  await user.click(screen.getByText("Optional details"));
  await user.type(
    screen.getByLabelText("Work instructions"),
    "Private instructions",
  );
  await user.click(screen.getByRole("button", { name: "Create" }));
  await waitFor(() =>
    expect(currentUrl()).toBe("/agents/from-trailing-slash?from=%2Fagents"),
  );
  await waitFor(async () => {
    expect(await store.load("agent", ids.task)).toEqual({
      closed: true,
      fields: { kind: "agent" },
      phase: "completed",
      receipt: {
        kind: "agents",
        id: expect.any(String),
        slug: "from-trailing-slash",
      },
    });
  });
  expect(await store.list("agent")).toMatchObject([
    { id: ids.task, title: "", dirty: false, pending: false, completed: false },
  ]);
});

it("lists recoverable drafts from metadata even when a sibling record cannot be read", async () => {
  const store = memoryStore();
  await store.save("agent", uuid(940), {
    fields: {
      ...initialFields("agent", []),
      name: "Recover this agent",
      workInstructions: "Private text",
    },
    phase: "editing",
    dirty: true,
  });
  await store.save("agent", uuid(941), null);
  const user = start("/create/agents", createMockApi({ delay: 0 }), store);
  expect(
    await screen.findByText("Some locally saved drafts could not be read."),
  ).toBeInTheDocument();
  await user.click(screen.getByText("Saved drafts"));
  expect(screen.getByText("Recover this agent")).toBeInTheDocument();
  expect(screen.queryByText("Private text")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Resume draft" }));
  expect(
    await screen.findByDisplayValue("Recover this agent"),
  ).toBeInTheDocument();
});

it("returns from a child creation with only its originating team field filled", async () => {
  const api = createMockApi({ delay: 0 });
  const user = start("/create/teams?from=%2Fteams", api);
  await user.type(await screen.findByLabelText("Name"), "Draft team");
  const leader = screen.getByRole("group", { name: "Leader" });
  await user.click(within(leader).getByRole("button", { name: "New agent" }));
  await user.type(await screen.findByLabelText("Name"), "Automation Lead");
  await user.click(screen.getByRole("button", { name: "Create" }));
  expect(await screen.findByDisplayValue("Draft team")).toBeInTheDocument();
  expect(
    await within(screen.getByRole("group", { name: "Leader" })).findByText(
      "Automation Lead",
    ),
  ).toBeInTheDocument();
  await user.click(screen.getByText("Optional details"));
  expect(
    within(screen.getByRole("group", { name: "Workers" })).queryByText(
      "Automation Lead",
    ),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Create" }));
  await waitFor(() =>
    expect(currentUrl()).toBe("/teams/draft-team?from=%2Fteams"),
  );
  const created = await api.list("teams", "", { name: "Draft team" });
  expect(created.items[0].workerCount).toBe(0);
});

it("distinguishes unsupported direct creation from discovery failure", async () => {
  const api = createMockApi({ delay: 0 });
  api.info = vi
    .fn()
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValue({
      apiVersion: "v2",
      supportedContractVersions: ["v2"],
      capabilities: ["roles.worker"],
    });
  const createTeam = vi.spyOn(api.manualCreation!, "createTeam");
  const user = start("/create/teams", api);
  expect(
    await screen.findByText("Could not check creation support."),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(
    await screen.findByText(
      "Update the connected Bee Team installation to create teams and tasks here.",
    ),
  ).toBeInTheDocument();
  expect(createTeam).not.toHaveBeenCalled();
});

it("selects a board beyond the first page and delegates directly to the note editor", async () => {
  const seed = makeSeed();
  const first = seed.boards[0];
  seed.boards = Array.from({ length: 31 }, (_, index) => ({
    ...first,
    id: uuid(800 + index),
    name: `Board ${String(index + 1).padStart(2, "0")}`,
  }));
  const api = createMockApi({ delay: 0, seed });
  api.info = async () => ({
    apiVersion: "v2",
    supportedContractVersions: ["v2"],
    capabilities: ["roles.worker", "boards.notes"],
  });
  const user = start(
    `/create/notes?draftId=${ids.task}&from=https%3A%2F%2Felsewhere.example`,
    api,
  );
  const more = await screen.findByRole("button", { name: "Load more" });
  await user.click(more);
  await user.click(await screen.findByRole("button", { name: "Board 31" }));
  await user.click(screen.getByRole("button", { name: "Open note editor" }));
  const target = `/boards/${uuid(830)}/notes/new?draftId=${ids.task}&from=%2Fboards%2F${uuid(830)}`;
  await waitFor(() => expect(currentUrl()).toBe(target));
});

it("keeps the original draft when leaving during a request and does not navigate on late success", async () => {
  const api = createMockApi({ delay: 0 });
  const originalCreate = api.manualCreation!.createAgent;
  let reply = () => {};
  const release = new Promise<void>((resolve) => {
    reply = resolve;
  });
  api.manualCreation!.createAgent = async (body, key) => {
    const result = await originalCreate(body, key);
    await release;
    return result;
  };
  const store = memoryStore();
  const user = start(
    `/create/agents?draftId=${ids.task}&from=%2Fagents`,
    api,
    store,
  );
  await user.type(await screen.findByLabelText("Name"), "Late result");
  await user.click(screen.getByRole("button", { name: "Create" }));
  await screen.findByText("Creating…");
  await user.click(screen.getByRole("button", { name: "Back" }));
  expect(
    screen.queryByRole("button", { name: "Discard draft and leave" }),
  ).not.toBeInTheDocument();
  await user.click(
    screen.getByRole("button", { name: "Keep draft and leave" }),
  );
  await waitFor(() => expect(currentUrl()).toBe("/agents"));
  reply();
  await waitFor(async () => {
    const restored = await store.load("agent", ids.task);
    expect(restored).toMatchObject({
      phase: "completed",
      receipt: { slug: "late-result" },
    });
  });
  expect(currentUrl()).toBe("/agents");
});

it("revalidates a task's board mode and asks for a fresh click before sending", async () => {
  const api = createMockApi({ delay: 0 });
  const createTask = vi.spyOn(api.manualCreation!, "createTask");
  function MountedCarouselTotal() {
    const { data } = useQuery({
      queryKey: ["board-cards-first", ids.board, { kind: "task" }],
      queryFn: () => api.list("tasks", ids.board),
    });
    return data ? (
      <output data-testid="carousel-total">{data.total}</output>
    ) : null;
  }
  const user = start(
    `/create/tasks?boardId=${ids.board}`,
    api,
    memoryStore(),
    <MountedCarouselTotal />,
  );
  const initialTotal = Number(
    (await screen.findByTestId("carousel-total")).textContent,
  );
  await user.type(
    await screen.findByLabelText("Title"),
    "Task on updated board",
  );
  expect(
    await screen.findByText(
      "The task's effective autonomy is manual. Work starts separately.",
    ),
  ).toBeInTheDocument();
  await user.click(
    await within(screen.getByRole("group", { name: "Owner agent" })).findByRole(
      "button",
      { name: /Lia/ },
    ),
  );
  await user.click(
    await within(
      screen.getByRole("group", { name: "Executor agent" }),
    ).findByRole("button", { name: /Eva/ }),
  );
  await user.type(screen.getByLabelText("Project key"), "srv");
  await user.type(screen.getByLabelText("Project name"), "Backend");
  await user.type(
    screen.getByLabelText("Absolute checkout path"),
    "/work/backend",
  );
  const board = await api.get("boards", ids.board);
  await api.patch(
    "boards",
    ids.board,
    { autonomyMode: "automatic" },
    board.version,
  );
  await user.click(screen.getByRole("button", { name: "Create" }));
  expect(
    await screen.findByText(
      "The board's autonomy changed. Review the updated mode before creating the task.",
    ),
  ).toBeInTheDocument();
  expect(createTask).not.toHaveBeenCalled();
  expect(
    await screen.findByText(
      "This board gives the task effective automatic autonomy. The task's own preference is manual. Work starts separately.",
    ),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Create" }));
  const expected = "/tasks/task-on-updated-board";
  await waitFor(() => expect(currentUrl()).toBe(expected));
  await waitFor(() =>
    expect(screen.getByTestId("carousel-total")).toHaveTextContent(
      String(initialTotal + 1),
    ),
  );
  const created = await api.resolveSlug("tasks", "task-on-updated-board");
  expect(await api.get("tasks", created.id)).toMatchObject({
    statusId: uuid(50),
    authorAgentId: ids.agent,
    executorAgentId: uuid(34),
    autonomyMode: "manual",
    currentSummary: "",
    executionContext: { effectiveMode: "automatic" },
    workScope: {
      projects: [{ key: "srv", name: "Backend", rootPath: "/work/backend" }],
    },
  });
});

it.each(["pending", "failed"] as const)(
  "requires an observed board mode after a %s board load",
  async (initialLoad) => {
    const api = createMockApi({ delay: 0 });
    const get = api.get;
    let first = true;
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    api.get = async (resource, id) => {
      if (resource === "boards" && first) {
        first = false;
        await held;
        if (initialLoad === "failed")
          throw new ApiError(0, "network_error", "Offline");
      }
      return get(resource, id);
    };
    const original = await get("boards", ids.board);
    await api.patch(
      "boards",
      ids.board,
      { autonomyMode: "automatic" },
      original.version,
    );
    const createTask = vi.spyOn(api.manualCreation!, "createTask");
    const store = memoryStore();
    await store.save("task", ids.task, {
      phase: "editing",
      dirty: true,
      fields: {
        ...initialFields("task", []),
        title: "Task requires shown autonomy",
        boardId: ids.board,
        authorAgentId: ids.agent,
        executorAgentId: uuid(34),
        projects: [
          {
            draftKey: ids.team,
            key: "srv",
            name: "Backend",
            rootPath: "/work/backend",
          },
        ],
      },
    });
    const user = start(`/create/tasks?draftId=${ids.task}`, api, store);
    const create = await screen.findByRole("button", { name: "Create" });
    if (initialLoad === "failed") {
      finish();
      await screen.findByText("Could not load the current selection.");
    }
    expect(create).toBeDisabled();
    fireEvent.submit(create.closest("form")!);
    if (initialLoad === "pending") finish();
    else await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText(
        /This board gives the task effective automatic autonomy/,
      ),
    ).toBeInTheDocument();
    expect(createTask).not.toHaveBeenCalled();
    await user.click(create);
    await waitFor(() => expect(createTask).toHaveBeenCalledTimes(1));
  },
);
