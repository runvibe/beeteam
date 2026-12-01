import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { ApiProvider } from "@/api/context";
import type { BeeApi } from "@/api/types";
import { setLocalePreference } from "@/i18n";
import { MixedBoard } from "./mixed-board";
import { NoteDragProvider, useNoteDrag } from "./notes/note-board-drag";

it("hides empty-column text until a background refresh settles", async () => {
  setLocalePreference("en");
  const empty = { items: [], total: 0, noteTotal: 0, taskTotal: 0, hasMore: false };
  let finish!: (value: typeof empty) => void;
  const listBoardCards = vi.fn(async () => empty);
  const api = { list: async () => ({ items: [{ id: "column", name: "Backlog" }] }), notes: { listBoardCards } } as unknown as BeeApi;
  function Refresh() { const client = useQueryClient(); return <button onClick={() => void client.invalidateQueries({ queryKey: ["board-cards"] })}>Refresh</button>; }
  render(<ApiProvider api={api}><Refresh /><MixedBoard boardId="board" filters={{}} kind="all" /></ApiProvider>);
  expect(await screen.findByText("No cards")).toBeVisible();
  listBoardCards.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.click(screen.getByText("Refresh"));
  await waitFor(() => expect(screen.queryByText("No cards")).not.toBeInTheDocument());
  await act(async () => finish(empty));
  expect(await screen.findByText("No cards")).toBeVisible();
});

it("keeps movement pending until the move and its refresh finish", async () => {
  let finish!: () => void;
  const move = () => new Promise<void>(resolve => { finish = resolve; });
  function Probe() { const drag = useNoteDrag()!; return <><button onClick={() => void drag.commit({ id: "note", boardId: "board", move }, { statusId: "next" })}>Move</button><output>{drag.moving ? "Moving" : "Idle"}</output></>; }
  render(<NoteDragProvider><Probe /></NoteDragProvider>);
  fireEvent.click(screen.getByText("Move"));
  expect(screen.getByText("Moving")).toBeVisible();
  await act(async () => finish());
  expect(screen.getByText("Idle")).toBeVisible();
});
