import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type {
  KeyboardEvent as ReactKey,
  PointerEvent as ReactPointer,
} from "react";
import { useGesture } from "./gesture";

function harness() {
  const grid = document.createElement("ul"),
    panel = document.createElement("div"),
    origin = document.createElement("li"),
    handle = document.createElement("button");
  handle.setAttribute("data-grid-drag-handle", "");
  origin.append(handle);
  grid.append(origin);
  panel.append(grid);
  document.body.append(panel);
  let width = 744;
  grid.getBoundingClientRect = () =>
    ({ left: 0, top: -panel.scrollTop, width, height: 180 }) as DOMRect;
  panel.getBoundingClientRect = () => ({ top: 0, bottom: 500 }) as DOMRect;
  handle.setPointerCapture = vi.fn();
  handle.hasPointerCapture = () => false;
  const action = vi.fn(),
    cancel = vi.fn(),
    ids = ["a", "b", "c"];
  const hook = renderHook(
    ({ ids, complete }) =>
      useGesture(
        ids,
        complete,
        { current: grid },
        { current: panel },
        action,
        cancel,
        ids.map((id, i) => ({
          id,
          x: i % 3,
          y: Math.floor(i / 3) * 8,
          w: 1,
          h: 8,
        })),
        3,
        true,
      ),
    { initialProps: { ids, complete: true } },
  );
  const key = (key: string, handleId = "a") =>
    act(() =>
      hook.result.current.keyboard(
        { key, preventDefault() {} } as ReactKey,
        handleId,
      ),
    );
  const start = (pointerType = "mouse", button = 0, edge?: "corner") =>
    act(() => {
      const down = new MouseEvent("pointerdown", { bubbles: true, button });
      Object.defineProperty(down, "pointerId", { value: 1 });
      handle.dispatchEvent(down);
      hook.result.current.pointer(
        {
          button,
          pointerType,
          isPrimary: true,
          pointerId: 1,
          clientX: 10,
          clientY: 100,
          currentTarget: handle,
          target: handle,
        } as unknown as ReactPointer<HTMLElement>,
        "a",
        edge,
      );
    });
  const send = (type: string, x: number, y = 100) =>
    act(() => {
      const ev = new MouseEvent(type, {
        bubbles: true,
        clientX: x,
        clientY: y,
      });
      Object.defineProperty(ev, "pointerId", { value: 1 });
      (type === "lostpointercapture" ? origin : handle).dispatchEvent(ev);
    });
  return {
    hook,
    action,
    cancel,
    key,
    start,
    send,
    origin,
    handle,
    resize: () => {
      width = 600;
    },
    end: () => {
      hook.unmount();
      panel.remove();
    },
  };
}
it("retains a keyboard UUID pair over an unrelated refresh and defers drop until fresh", () => {
  const h = harness();
  try {
    h.key(" ");
    h.key("ArrowRight");
    h.hook.rerender({ ids: ["a", "b", "c"], complete: false });
    expect(h.hook.result.current.drag).not.toBeNull();
    h.key(" ");
    expect(h.action).not.toHaveBeenCalled();
    h.hook.rerender({ ids: ["d", "a", "b", "c"], complete: true });
    expect(h.action).toHaveBeenCalledWith({
      type: "moveCard",
      snapWidth: 744,
      id: "a",
      x: 2,
      y: 0,
      columns: 3,
      activeIds: ["d", "a", "b", "c"],
    });
  } finally {
    h.end();
  }
});
it.each(["a", "b"])("cancels when involved UUID %s disappears", (missing) => {
  const h = harness();
  try {
    h.key(" ");
    h.key("ArrowRight");
    h.hook.rerender({
      ids: ["a", "b", "c"].filter((id) => id !== missing),
      complete: true,
    });
    expect(h.cancel).toHaveBeenCalledOnce();
    expect(h.action).not.toHaveBeenCalled();
  } finally {
    h.end();
  }
});
it("hit tests the last pointermove when pointerup precedes the next animation frame", () => {
  const h = harness();
  try {
    h.start();
    h.send("pointermove", 255);
    h.send("pointermove", 735);
    h.send("pointerup", 735);
    expect(h.action).toHaveBeenCalledWith({
      type: "moveCard",
      snapWidth: 744,
      id: "a",
      x: 2,
      y: 0,
      columns: 3,
      activeIds: ["a", "b", "c"],
    });
  } finally {
    h.end();
  }
});
it("rejects a drop after panel width changed without a pointermove", () => {
  const h = harness();
  try {
    h.start();
    h.send("pointermove", 255);
    h.resize();
    h.send("pointerup", 255);
    expect(h.action).not.toHaveBeenCalled();
    expect(h.cancel).toHaveBeenCalledOnce();
  } finally {
    h.end();
  }
});
it("keeps the picked card when Tab moves focus to another handle", () => {
  const h = harness();
  try {
    h.key(" ", "a");
    h.key("Tab", "a");
    h.key("ArrowRight", "b");
    h.key(" ", "b");
    expect(h.action).toHaveBeenCalledWith({
      type: "moveCard",
      snapWidth: 744,
      id: "a",
      x: 1,
      y: 0,
      columns: 3,
      activeIds: ["a", "b", "c"],
    });
  } finally {
    h.end();
  }
});
it.each(["pointercancel", "lostpointercapture", "Escape"])(
  "discards the activated preview on %s",
  (event) => {
    const h = harness();
    try {
      h.start();
      h.send("pointermove", 300);
      expect(document.querySelector(".board-grid-preview")).toBeTruthy();
      if (event === "Escape")
        act(() =>
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
        );
      else h.send(event, 300);
      h.send("pointerup", 500);
      expect(h.action).not.toHaveBeenCalled();
      expect(document.querySelector(".board-grid-preview")).toBeNull();
    } finally {
      h.end();
    }
  },
);

it("keeps short clicks, non-primary buttons and card-body gestures free of layout writes", () => {
  const h = harness();
  try {
    h.start();
    h.send("pointermove", 15);
    h.send("pointerup", 15);
    for (const button of [1, 2]) {
      h.start("mouse", button);
      h.send("pointermove", 300);
      h.send("pointerup", 300);
    }
    vi.useFakeTimers();
    h.handle.removeAttribute("data-grid-drag-handle");
    h.start("touch");
    h.send("pointermove", 25);
    act(() => vi.advanceTimersByTime(260));
    h.send("pointerup", 300);
    expect(h.action).not.toHaveBeenCalled();
    expect(h.hook.result.current.drag).toBeNull();
  } finally {
    vi.useRealTimers();
    h.end();
  }
});
it("ignores a noninteractive body but drags from the touch handle", () => {
  const h = harness();
  vi.useFakeTimers();
  try {
    h.handle.removeAttribute("data-grid-drag-handle");
    h.start();
    h.send("pointermove", 300);
    h.send("pointerup", 300);
    expect(h.action).not.toHaveBeenCalled();
    h.handle.setAttribute("data-grid-drag-handle", "");
    h.start("touch");
    h.send("pointermove", 300);
    act(() => vi.advanceTimersByTime(260));
    expect(document.querySelectorAll(".board-grid-preview")).toHaveLength(1);
    h.send("pointerup", 300);
    expect(h.action).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
    h.end();
  }
});
it("arms a stationary touch at 250 ms, then drops once", () => {
  const h = harness();
  vi.useFakeTimers();
  try {
    h.start("touch");
    act(() => vi.advanceTimersByTime(249));
    expect(h.hook.result.current.drag).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(h.hook.result.current.drag?.id).toBe("a");
    h.send("pointerup", 300);
    expect(h.action).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
    h.end();
  }
});
it("resizes immediately from a corner and commits the release cell", () => {
  const h = harness();
  try {
    h.start("touch", 0, "corner");
    expect(h.hook.result.current.drag?.edge).toBe("corner");
    h.send("pointermove", 260);
    h.send("pointerup", 530);
    expect(h.action).toHaveBeenCalledWith({
      type: "resizeCard",
      id: "a",
      w: 3,
      h: 8,
      columns: 3,
      activeIds: ["a", "b", "c"],
    });
  } finally {
    h.end();
  }
});

it("autoscrolls over unmounted rows with a stationary pointer", () => {
  vi.useFakeTimers();
  const h = harness();
  try {
    const ids = ["a", ...Array.from({ length: 999 }, (_, i) => String(i))];
    h.hook.rerender({ ids, complete: true });
    h.start();
    h.send("pointermove", 60, 495);
    const before = h.hook.result.current.operation;
    act(() => vi.advanceTimersByTime(1200));
    h.send("pointerup", 60, 495);
    expect(h.action.mock.calls[0][0].y).toBeGreaterThan(
      before?.type === "move" ? before.y : 0,
    );
    expect(h.action.mock.calls[0][0].activeIds).toHaveLength(1000);
  } finally {
    h.end();
    vi.useRealTimers();
  }
});

it("leaves the following link click usable after an activated gesture is cancelled", () => {
  const h = harness();
  const anchor = document.createElement("a");
  h.origin.append(anchor);
  try {
    h.start();
    h.send("pointermove", 300);
    h.send("pointercancel", 300);
    const click = () =>
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        detail: 1,
        ctrlKey: true,
      });
    expect(h.origin.dispatchEvent(click())).toBe(false);
    anchor.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(anchor.dispatchEvent(click())).toBe(true);
  } finally {
    h.end();
  }
});
it("removes the preview and ignores the subsequent release after navigation unmounts the grid", () => {
  const h = harness();
  h.start();
  h.send("pointermove", 300);
  h.end();
  h.send("pointerup", 500);
  expect(document.querySelector(".board-grid-preview")).toBeNull();
  expect(h.action).not.toHaveBeenCalled();
});

it.each(["Escape", "unmount"] as const)(
  "keeps the primary compatibility click guarded across another pointer and %s",
  (mode) => {
    const h = harness();
    const dispatch = (name: string, id: number, legacy = false) => {
      const event = new MouseEvent(name, {
        bubbles: true,
        cancelable: true,
        detail: 1,
      });
      if (!legacy) Object.defineProperty(event, "pointerId", { value: id });
      return window.dispatchEvent(event);
    };
    dispatch("pointerdown", 1);
    h.start("touch", 0, "corner");
    dispatch("pointerdown", 2);
    dispatch("pointerup", 2);
    expect(dispatch("click", 2)).toBe(true);
    if (mode === "Escape")
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    else h.end();
    dispatch("pointerup", 1);
    expect(dispatch("click", 1, mode === "Escape")).toBe(false);
    expect(dispatch("click", 2)).toBe(true);
    expect(h.action).not.toHaveBeenCalled();
    if (mode === "Escape") h.end();
  },
);
