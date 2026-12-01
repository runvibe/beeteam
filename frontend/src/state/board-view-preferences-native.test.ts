import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { preferenceStore } from "./board-view-preferences";
import { apply, initial } from "@/features/board-grid/order";
import { layoutForColumns } from "@/features/board-grid/preference-layout";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
it("recalculates the local move against a competing native resize", async () => {
  const a = crypto.randomUUID(),
    b = crypto.randomUUID(),
    activeIds = [b, a];
  const starting = initial();
  const concurrent = apply(starting, {
    type: "resizeCard",
    id: b,
    w: 2,
    h: 21,
    activeIds,
    columns: 2,
  });
  const move = {
    type: "moveCard" as const,
    id: a,
    x: 0,
    y: 32,
    activeIds,
    columns: 2,
  };
  const expected = apply(concurrent, move);
  vi.mocked(invoke)
    .mockResolvedValueOnce({ applied: true, value: starting })
    .mockResolvedValueOnce({ applied: false, value: concurrent })
    .mockResolvedValueOnce({ applied: true, value: expected });
  window.__BEE_LOCAL_DRAFT_SCOPE__ = "native";
  try {
    const saved = await preferenceStore(a, "native").execute(move);
    expect(invoke).toHaveBeenNthCalledWith(3, "board_preferences", {
      request: {
        boardId: a,
        operation: "compareAndSet",
        revision: 1,
        value: expected,
      },
    });
    expect(
      layoutForColumns(saved, activeIds, 2).find((i) => i.id === b),
    ).toMatchObject({ w: 2, h: 21 });
  } finally {
    delete window.__BEE_LOCAL_DRAFT_SCOPE__;
  }
});
