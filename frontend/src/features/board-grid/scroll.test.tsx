import { render, fireEvent, screen, waitFor } from "@testing-library/react";
import { it, vi, expect } from "vitest";
import { ApiProvider } from "@/api/context";
import type { BeeApi } from "@/api/types";
import { BoardGrid } from "./grid";
import { initial } from "./order";
it("restores a deep multi-column anchor when the Grid remounts from fresh query cache", async () => {
  const items = Array.from({ length: 40 }, (_, i) => ({
    kind: "note",
    note: { id: String(i), statusId: "s", title: "Note " + i, excerpt: "" },
  }));
  const fetch = vi.fn(async () => ({ items, hasMore: false, offset: 0 }));
  const api = {
    list: async () => ({ items: [{ id: "s" }], hasMore: false, offset: 0 }),
    notes: { listBoardCards: fetch },
  } as unknown as BeeApi;
  const width = vi
    .spyOn(Element.prototype, "clientWidth", "get")
    .mockReturnValue(744);
  const bounds = vi
    .spyOn(Element.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: HTMLElement) {
      if (!this.matches("li")) return { top: 0, bottom: 400 } as DOMRect;
      const top =
        (parseInt(this.style.gridRow) - 1) * 192 -
        (this.closest(".board-grid-scroll")?.scrollTop ?? 0);
      return { top, bottom: top + 180 } as DOMRect;
    });
  const value = { ...initial(), orderedCardIds: items.map((c) => c.note.id) };
  const toggle = (show: boolean) => (
    <ApiProvider api={api}>
      {show && (
        <BoardGrid
          boardId="scroll"
          filters={{}}
          kind="all"
          readOnly
          ready
          value={value}
          act={() => {}}
          clear={() => {}}
        />
      )}
    </ApiProvider>
  );
  try {
    const view = render(toggle(true));
    await screen.findByRole("link", { name: "Note 39" });
    const getPanel = () =>
      view.container.querySelector(".board-grid-scroll") as HTMLElement;
    const panel = getPanel();
    panel.scrollTop = 8 * 192 + 31;
    fireEvent.scroll(panel);
    view.rerender(toggle(false));
    view.rerender(toggle(true));
    await waitFor(() => expect(getPanel().scrollTop).toBe(8 * 192 + 31));
    expect(fetch).toHaveBeenCalledOnce();
  } finally {
    bounds.mockRestore();
    width.mockRestore();
  }
});
