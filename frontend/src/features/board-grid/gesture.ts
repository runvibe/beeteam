import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, RefObject } from "react";
import type { Operation } from "./order";
import { GAP, ROW, type Cell } from "./layout";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
  id: string;
}
export function insertion(boxes: Box[], x: number, y: number) {
  let best = Infinity,
    index = 0;
  for (const [i, r] of boxes.entries()) {
    const dx = Math.max(r.left - x, 0, x - r.left - r.width),
      dy = Math.max(r.top - y, 0, y - r.top - r.height);
    const distance = dx * dx + dy * dy;
    if (distance < best) {
      best = distance;
      index =
        i +
        Number(
          y >= r.top + r.height || (y >= r.top && x >= r.left + r.width / 2),
        );
    }
  }
  return index;
}
type Drag = {
  id: string;
  index: number;
  keyboard: boolean;
  anchor: string | null;
  side: "before" | "after";
};
function target(
  ids: string[],
  id: string,
  index: number,
  keyboard: boolean,
): Drag {
  const others = ids.filter((item) => item !== id);
  return {
    id,
    index,
    keyboard,
    anchor: others[index] ?? others.at(-1) ?? null,
    side: index === others.length ? "after" : "before",
  };
}
function resolvedIndex(d: Drag, ids: string[]) {
  if (!d.anchor) return 0;
  const i = ids.indexOf(d.anchor);
  return i - Number(ids.indexOf(d.id) < i) + Number(d.side === "after");
}
export function useGesture(
  ids: string[],
  enabled: boolean,
  container: RefObject<HTMLUListElement | null>,
  scroller: RefObject<HTMLDivElement | null>,
  act: (op: Operation) => void,
  onCancel: () => void,
  cells: Cell[],
  columnCount: number,
  allowed: boolean,
) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const current = useRef<Drag | null>(null),
    cleanup = useRef<() => void>(() => {});
  const pendingDrop = useRef(false);
  const live = useRef({
    ids,
    cells,
    enabled,
    allowed,
    act,
    onCancel,
    columnCount,
  });
  live.current = { ids, cells, enabled, allowed, act, onCancel, columnCount };
  const put = (d: Drag | null) => {
    current.current = d;
    setDrag(d);
  };
  const cancel = () => {
    pendingDrop.current = false;
    cleanup.current();
    put(null);
  };
  const interrupted = () => {
    cancel();
    live.current.onCancel();
  };
  const releaseClickGuard = useRef<() => void>(() => {});
  function guardActivatedClick() {
    releaseClickGuard.current();
    const release = () => {
      window.removeEventListener("click", block, true);
      window.removeEventListener("pointerdown", release, true);
    };
    const block = (event: MouseEvent) => {
      if (event.detail > 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      release();
    };
    window.addEventListener("click", block, true);
    window.addEventListener("pointerdown", release, true);
    releaseClickGuard.current = release;
  }
  function commit() {
    const d = current.current;
    if (!d) return;
    if (
      !live.current.allowed ||
      !live.current.ids.includes(d.id) ||
      (d.anchor && !live.current.ids.includes(d.anchor))
    ) {
      interrupted();
      return;
    }
    if (!live.current.enabled) {
      pendingDrop.current = true;
      cleanup.current();
      return;
    }
    if (d.anchor)
      live.current.act({
        type: "move",
        id: d.id,
        anchor: d.anchor,
        side: d.side,
      });
    cancel();
  }
  useEffect(
    () => () => {
      cleanup.current();
      releaseClickGuard.current();
    },
    [],
  );
  useEffect(() => {
    const d = current.current;
    if (!d) return;
    if (
      !allowed ||
      !ids.includes(d.id) ||
      (d.anchor && !ids.includes(d.anchor))
    )
      interrupted();
    else if (enabled && pendingDrop.current) commit();
  }, [ids, enabled, allowed]);
  function keyboard(e: KeyboardEvent, id: string) {
    const d = current.current;
    if (!enabled && !d) return;
    if (e.key === " ") {
      e.preventDefault();
      if (d) commit();
      else {
        put(target(ids, id, ids.indexOf(id), true));
      }
    } else if (d && e.key === "Escape") {
      e.preventDefault();
      cancel();
    } else if (d && !pendingDrop.current && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const forward = ["ArrowDown", "ArrowRight"].includes(e.key);
      put(
        target(
          ids,
          d.id,
          Math.max(
            0,
            Math.min(
              ids.length - 1,
              resolvedIndex(d, ids) + (forward ? 1 : -1),
            ),
          ),
          true,
        ),
      );
    }
  }
  function pointer(e: PointerEvent<HTMLButtonElement>, id: string) {
    if (
      !enabled ||
      e.button !== 0 ||
      !e.isPrimary ||
      !container.current ||
      !scroller.current
    )
      return;
    cleanup.current();
    const grid = container.current,
      panel = scroller.current,
      handle = e.currentTarget,
      pid = e.pointerId;
    const startX = e.clientX,
      startY = e.clientY,
      origin = handle.closest("li")!,
      rect = origin.getBoundingClientRect();
    const surface = grid.getBoundingClientRect();
    const stride = (surface.width + GAP) / columnCount;
    function hitBoxes(order: string[], baseCells: Cell[]) {
      return baseCells.flatMap((c, i) =>
        order[i] === id
          ? []
          : [
              {
                id: order[i],
                left: c.x * stride,
                top: c.y * (ROW + GAP),
                width: c.w * stride - GAP,
                height: c.h * (ROW + GAP) - GAP,
              },
            ],
      );
    }
    let geometryIds = ids,
      geometryCells = cells,
      boxes = hitBoxes(ids, cells);
    let lastX = NaN,
      lastY = NaN;
    let x = startX,
      y = startY,
      frame = 0,
      preview: HTMLElement | undefined,
      ghost: HTMLElement | undefined;
    function hit(px: number, py: number) {
      const r = grid.getBoundingClientRect();
      if (
        r.width !== surface.width ||
        columnCount !== live.current.columnCount
      ) {
        interrupted();
        return false;
      }
      const localX = px - r.left,
        localY = py - r.top;
      // A refresh can repack tiles under a stationary pointer. Keep its
      // chosen UUID pair until the pointer or the scrolled surface moves.
      if (localX === lastX && localY === lastY) return true;
      lastX = localX;
      lastY = localY;
      if (
        geometryIds !== live.current.ids ||
        geometryCells !== live.current.cells
      ) {
        geometryIds = live.current.ids;
        geometryCells = live.current.cells;
        boxes = hitBoxes(geometryIds, geometryCells);
      }
      const index = insertion(boxes, localX, localY);
      const anchor = boxes[index]?.id ?? boxes.at(-1)?.id ?? null;
      const side = index === boxes.length ? "after" : "before";
      if (current.current?.anchor !== anchor || current.current?.side !== side)
        put({ id, index, keyboard: false, anchor, side });
      return true;
    }
    function tick() {
      if (!preview) return;
      const bounds = panel.getBoundingClientRect();
      const scroll =
        y < bounds.top + 48
          ? -Math.ceil((bounds.top + 48 - y) / 4)
          : y > bounds.bottom - 48
            ? Math.ceil((y - bounds.bottom + 48) / 4)
            : 0;
      panel.scrollTop += Math.max(-24, Math.min(24, scroll));
      if (!hit(x, y)) return;
      preview.style.transform = `translate3d(${x - startX}px,${y - startY}px,0)`;
      frame = requestAnimationFrame(tick);
    }
    function move(ev: globalThis.PointerEvent) {
      if (ev.pointerId !== pid) return;
      x = ev.clientX;
      y = ev.clientY;
      if (!preview && Math.hypot(x - startX, y - startY) >= 5) {
        if (!live.current.enabled || !live.current.ids.includes(id)) {
          cancel();
          return;
        }
        preview = origin.cloneNode(true) as HTMLElement;
        guardActivatedClick();
        preview.inert = true;
        preview.setAttribute("aria-hidden", "true");
        preview.classList.add("board-grid-preview");
        Object.assign(preview.style, {
          position: "fixed",
          left: rect.left + "px",
          top: rect.top + "px",
          width: rect.width + "px",
          height: rect.height + "px",
        });
        ghost = origin.cloneNode(true) as HTMLElement;
        ghost.inert = true;
        ghost.setAttribute("aria-hidden", "true");
        ghost.classList.add("board-grid-origin");
        Object.assign(ghost.style, {
          position: "absolute",
          left:
            rect.left -
            panel.getBoundingClientRect().left +
            panel.scrollLeft +
            "px",
          top:
            rect.top -
            panel.getBoundingClientRect().top +
            panel.scrollTop +
            "px",
          width: rect.width + "px",
          height: rect.height + "px",
        });
        panel.append(ghost);
        document.body.append(preview);
        put(target(ids, id, ids.indexOf(id), false));
        tick();
      }
    }
    function up(ev: globalThis.PointerEvent) {
      if (ev.pointerId === pid) {
        if (preview) {
          cancelAnimationFrame(frame);
          if (hit(ev.clientX, ev.clientY)) commit();
        } else cancel();
      }
    }
    function escape(ev: globalThis.KeyboardEvent) {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        cancel();
      }
    }
    handle.setPointerCapture(pid);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", cancel);
    handle.addEventListener("lostpointercapture", cancel);
    window.addEventListener("keydown", escape, true);
    cleanup.current = () => {
      cleanup.current = () => {};
      cancelAnimationFrame(frame);
      preview?.remove();
      ghost?.remove();
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", cancel);
      handle.removeEventListener("lostpointercapture", cancel);
      window.removeEventListener("keydown", escape, true);
      if (handle.hasPointerCapture(pid)) handle.releasePointerCapture(pid);
    };
  }
  const resolved = drag ? resolvedIndex(drag, ids) : 0;
  return {
    drag: drag && drag.index !== resolved ? { ...drag, index: resolved } : drag,
    pointer,
    keyboard,
  };
}
