import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { setLocalePreference } from "@/i18n";
import type { BoardCard } from "@/api/notes";
import { FreeCanvas } from "./free-canvas";
const id = "note1";
const card = { x: 10, y: 12, w: 300, h: 200, z: 1 };
const layout = { cards: { [id]: card }, camera: { x: 0, y: 0, scale: 0.5 } };
const byId = new Map([
  [
    id,
    {
      kind: "note",
      note: { id, title: "One", excerpt: "Body", statusId: "s" },
    } as BoardCard,
  ],
]);
function mount(enabled = true, complete = true) {
  setLocalePreference("en");
  const action = vi.fn();
  const view = render(
    <FreeCanvas
      layout={layout}
      byId={byId}
      ids={[id]}
      statuses={new Map()}
      act={action}
      enabled={enabled}
      complete={complete}
    />,
  );
  const panel = view.container.querySelector(".board-free-viewport")!;
  const tile = view.container.querySelector(".board-free-card")!;
  function pointer(
    target: EventTarget,
    type: string,
    x: number,
    y: number,
    touch = false,
  ) {
    const e = new MouseEvent(type, {
      bubbles: true,
      button: 0,
      clientX: x,
      clientY: y,
    });
    Object.defineProperties(e, {
      isPrimary: { value: true },
      pointerId: { value: 17 },
      pointerType: { value: touch ? "touch" : "mouse" },
    });
    act(() => {
      target.dispatchEvent(e);
    });
  }
  return { view, action, panel, tile, pointer };
}
it("commits release coordinates in world pixels and cancels resizes", () => {
  const { pointer, action, tile } = mount();
  pointer(tile, "pointerdown", 10, 20);
  pointer(window, "pointerup", 40, 35);
  expect(action).toHaveBeenCalledExactlyOnceWith({
    type: "moveFreeCard",
    id,
    x: 70,
    y: 42,
  });
  pointer(
    tile.querySelector('[data-resize-edge="corner"]')!,
    "pointerdown",
    0,
    0,
  );
  pointer(window, "pointermove", 20, 30);
  fireEvent.keyDown(window, { key: "Escape" });
  pointer(window, "pointerup", 22, 32);
  expect(action).toHaveBeenCalledTimes(1);
});
it("pans a touch swipe begun on a card before hold and leaves links actionable", () => {
  const { pointer, action, tile } = mount();
  const link = screen.getByRole("link", { name: "One" });
  pointer(link, "pointerdown", 10, 20, true);
  pointer(window, "pointerup", 40, 35, true);
  expect(action).not.toHaveBeenCalled();
  pointer(tile, "pointerdown", 10, 20, true);
  pointer(tile, "pointermove", 25, 27, true);
  pointer(tile, "lostpointercapture", 25, 27, true);
  pointer(window, "pointerup", 40, 35, true);
  expect(action).toHaveBeenCalledExactlyOnceWith({
    type: "setFreeCamera",
    camera: { x: 30, y: 15, scale: 0.5 },
  });
});
it("coalesces wheel saves and flushes the final camera when switching modes", () => {
  vi.useFakeTimers();
  try {
    const { view, panel, action } = mount(false, false);
    expect(screen.getByRole("button", { name: "Fit all" })).toBeDisabled();
    fireEvent.wheel(panel, { deltaY: 12 });
    fireEvent.wheel(panel, { deltaY: 14 });
    expect(action).not.toHaveBeenCalled();
    view.unmount();
    expect(action).toHaveBeenCalledExactlyOnceWith({
      type: "setFreeCamera",
      camera: { x: 0, y: -26, scale: 0.5 },
    });
  } finally {
    vi.useRealTimers();
  }
});
