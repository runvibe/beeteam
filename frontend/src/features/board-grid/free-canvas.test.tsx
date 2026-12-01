import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { setLocalePreference } from "@/i18n";
import type { BoardCard } from "@/api/notes";
import { FreeCanvas } from "./free-canvas";
const id = "note1";
const card = { x: 10, y: 12, w: 300, h: 200, z: 1 };
const layout = {
  cards: { [id]: card, other: { ...card, x: 330 } },
  camera: { x: 0, y: 0, scale: 0.5 },
};
const byId = new Map([
  [
    id,
    {
      kind: "note",
      note: { id, title: "One", excerpt: "Body", statusId: "s" },
    } as BoardCard,
  ],
]);
byId.set("other", {
  kind: "note",
  note: { id: "other", title: "Two", excerpt: "", statusId: "s" },
} as BoardCard);
function mount(enabled = true, complete = true) {
  setLocalePreference("en");
  const action = vi.fn();
  const view = render(
    <FreeCanvas
      layout={layout}
      byId={byId}
      ids={[id, "other"]}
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
it("leaves modified shortcuts available to the browser and handles plain camera keys", () => {
  const { action, panel } = mount();
  for (const modifier of ["ctrlKey", "metaKey", "altKey"]) {
    for (const key of ["f", "=", "-", "0", "ArrowLeft"]) {
      expect(fireEvent.keyDown(panel, { key, [modifier]: true })).toBe(true);
    }
  }
  expect(action).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(panel, { key: "ArrowLeft" })).toBe(false);
  expect(action).toHaveBeenCalledExactlyOnceWith({
    type: "setFreeCamera",
    camera: { ...layout.camera, x: 48 },
  });
});
it("snaps preview and release in world coordinates at half zoom and cancels resizes", () => {
  const { pointer, action, tile } = mount();
  pointer(
    screen.getByRole("button", { name: "Move One" }),
    "pointerdown",
    10,
    20,
  );
  pointer(window, "pointermove", 40, 35);
  expect(tile).toHaveStyle({ left: "72px", top: "48px" });
  pointer(window, "pointerup", 40, 35);
  expect(action).toHaveBeenCalledExactlyOnceWith({
    type: "moveFreeCard",
    id,
    x: 72,
    y: 48,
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
it("leaves card bodies and links alone while blank canvas still pans", () => {
  const { pointer, action, tile, panel } = mount();
  const link = screen.getByRole("link", { name: "One" });
  pointer(link, "pointerdown", 10, 20, true);
  pointer(window, "pointerup", 40, 35, true);
  expect(action).not.toHaveBeenCalled();
  pointer(tile, "pointerdown", 10, 20, true);
  pointer(tile, "pointermove", 25, 27, true);
  pointer(tile, "lostpointercapture", 25, 27, true);
  pointer(window, "pointerup", 40, 35, true);
  expect(action).not.toHaveBeenCalled();
  pointer(panel, "pointerdown", 10, 20, true);
  pointer(window, "pointerup", 40, 35, true);
  expect(action).toHaveBeenCalledExactlyOnceWith({
    type: "setFreeCamera",
    camera: { x: 30, y: 15, scale: 0.5 },
  });
});
it("snaps resize preview and commit without moving another card", () => {
  const { pointer, tile, view, action } = mount();
  const other = view.container.querySelector('[data-id="other"]')!;
  pointer(
    tile.querySelector('[data-resize-edge="corner"]')!,
    "pointerdown",
    0,
    0,
  );
  pointer(window, "pointermove", 17, 22);
  expect(tile).toHaveStyle({ width: "336px", height: "240px" });
  expect(other).toHaveStyle({
    left: "330px",
    top: "12px",
    width: "300px",
    height: "200px",
  });
  pointer(window, "pointerup", 17, 22);
  expect(action).toHaveBeenCalledExactlyOnceWith({
    type: "resizeFreeCard",
    id,
    w: 336,
    h: 240,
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

it("cancels with Escape on the menu trigger after Tab without stealing focus", async () => {
  const user = userEvent.setup(),
    { tile, action } = mount();
  act(() => (tile as HTMLElement).focus());
  await user.keyboard(" [ArrowRight][Tab][Tab]");
  const menu = screen.getByRole("button", { name: "Actions for One" });
  expect(menu).toHaveFocus();
  await user.keyboard("[Escape]");
  expect(menu).toHaveFocus();
  expect(tile).toHaveStyle({ left: "10px" });
  await user.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(action.mock.calls.map(([op]) => op.type)).toEqual(["setFreeCamera"]);
});
it.each(["other", "outside"])(
  "discards a keyboard move when focus leaves for %s",
  async (where) => {
    const user = userEvent.setup(),
      { tile, action, view } = mount();
    act(() => (tile as HTMLElement).focus());
    await user.keyboard(" [ArrowRight]");
    const destination =
      where === "other"
        ? view.container.querySelector<HTMLElement>('[data-id="other"]')!
        : screen.getByRole("button", { name: "Zoom in" });
    act(() => destination.focus());
    expect(tile).toHaveStyle({ left: "10px" });
    await user.keyboard("[Escape][Enter]");
    expect(destination).toHaveFocus();
    expect(
      action.mock.calls.filter(([op]) => op.type === "moveFreeCard"),
    ).toEqual([]);
  },
);
it("preserves menu-started keyboard mode when Radix restores focus", async () => {
  const user = userEvent.setup(),
    { tile, action } = mount();
  await user.click(screen.getByRole("button", { name: "Actions for One" }));
  await user.click(await screen.findByRole("menuitem", { name: "Move One" }));
  expect(tile).toHaveFocus();
  await user.keyboard("[ArrowRight][Enter]");
  expect(action).toHaveBeenCalledExactlyOnceWith({
    type: "moveFreeCard",
    id,
    x: 24,
    y: 12,
  });
});
