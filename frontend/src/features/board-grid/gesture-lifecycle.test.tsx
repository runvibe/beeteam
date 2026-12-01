import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type {
  KeyboardEvent as ReactKey,
  PointerEvent as ReactPointer,
} from "react";
import { useGesture } from "./gesture";
import { pack } from "./layout";

function harness() {
  const grid = document.createElement("ul"),
    panel = document.createElement("div"),
    origin = document.createElement("li"),
    handle = document.createElement("button");
  origin.append(handle);
  grid.append(origin);
  panel.append(grid);
  document.body.append(panel);
  let width = 744;
  grid.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width, height: 180 }) as DOMRect;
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
        pack(
          ids.map(() => "small"),
          3,
        ),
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
  const start = () =>
    act(() =>
      hook.result.current.pointer(
        {
          button: 0,
          isPrimary: true,
          pointerId: 1,
          clientX: 10,
          clientY: 100,
          currentTarget: handle,
        } as ReactPointer<HTMLButtonElement>,
        "a",
      ),
    );
  const send = (type: string, x: number) =>
    act(() => {
      const ev = new MouseEvent(type, { clientX: x, clientY: 100 });
      Object.defineProperty(ev, "pointerId", { value: 1 });
      handle.dispatchEvent(ev);
    });
  return {
    hook,
    action,
    cancel,
    key,
    start,
    send,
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
      type: "move",
      id: "a",
      anchor: "c",
      side: "before",
    });
  } finally {
    h.end();
  }
});
it.each(["a", "c"])("cancels when involved UUID %s disappears", (missing) => {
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
      type: "move",
      id: "a",
      anchor: "c",
      side: "after",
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
      type: "move",
      id: "a",
      anchor: "c",
      side: "before",
    });
  } finally {
    h.end();
  }
});
it.each([
  [510, "c"],
  [520, "d"],
] as const)(
  "uses reconciled cells after removal and release at %i",
  (release, anchor) => {
    const h = harness();
    try {
      h.hook.rerender({ ids: ["a", "b", "c", "d"], complete: true });
      h.start();
      h.send("pointermove", 510);
      expect(h.hook.result.current.drag?.anchor).toBe("c");
      h.hook.rerender({ ids: ["a", "c", "d"], complete: true });
      if (release !== 510) h.send("pointermove", release);
      h.send("pointerup", release);
      expect(h.action).toHaveBeenCalledWith({
        type: "move",
        id: "a",
        anchor,
        side: "before",
      });
    } finally {
      h.end();
    }
  },
);
