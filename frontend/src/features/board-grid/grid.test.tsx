import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ApiProvider } from "@/api/context";
import { setLocalePreference } from "@/i18n";
import type { BeeApi } from "@/api/types";
import { BoardGrid } from "./grid";
import { initial } from "./order";

it("keeps partial cards openable and organization disabled until the failed page retries", async () => {
  setLocalePreference("en");
  const ids = [
    "00000000-0000-7000-8000-000000000001",
    "00000000-0000-7000-8000-000000000002",
  ];
  let failed = true;
  const fetch = vi.fn(async (_: string, { offset }: { offset: number }) => {
    if (offset === 1 && failed) {
      failed = false;
      throw Error("page");
    }
    return {
      offset,
      total: 2,
      nextOffset: offset === 0 ? 1 : null,
      hasMore: offset === 0,
      items: [
        {
          kind: "note",
          note: {
            id: ids[offset],
            title: "Note " + offset,
            excerpt: "Excerpt",
            statusId: "s",
          },
        },
      ],
    };
  });
  const api = {
    list: async () => ({
      items: [{ id: "s", name: "Backlog" }],
      hasMore: false,
      offset: 0,
    }),
    notes: { listBoardCards: fetch },
  } as unknown as BeeApi;
  const statusesChanged = vi.fn();
  const action = vi.fn(),
    value = { ...initial(), orderedCardIds: ids };
  const grid = (kind: "all" | "note") => (
    <ApiProvider api={api}>
      <BoardGrid
        boardId="b"
        filters={{}}
        kind={kind}
        readOnly
        value={value}
        act={action}
        ready
        onStatusesChange={statusesChanged}
        clear={() => {}}
      />
    </ApiProvider>
  );
  const view = render(grid("all"));
  expect(await screen.findByRole("link", { name: "Note 0" })).toBeVisible();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByRole("combobox", { name: "Status" })).toBeNull();
  expect(statusesChanged).toHaveBeenCalledWith([{ id: "s", name: "Backlog" }]);
  expect(view.container.querySelector("[data-resize-edge]")).toBeNull();
  expect(action).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Try again"));
  await waitFor(() =>
    expect(view.container.querySelectorAll("[data-resize-edge]")).toHaveLength(
      6,
    ),
  );
  expect(fetch).toHaveBeenCalledTimes(3);
  view.rerender(grid("note"));
  expect(view.container.querySelector("[data-resize-edge]")).toBeNull();
  expect(screen.getByText("Clear filters to organize")).toBeVisible();
});
