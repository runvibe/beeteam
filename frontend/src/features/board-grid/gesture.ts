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
type Drag = { id: string; index: number; keyboard: boolean };
export function useGesture(
  ids: string[],
  enabled: boolean,
  container: RefObject<HTMLUListElement | null>,
  scroller: RefObject<HTMLDivElement | null>,
  act: (op: Operation) => void,
  onCancel: () => void,
  cells: Cell[],
  columnCount: number,
) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const current = useRef<Drag | null>(null),
    cleanup = useRef<() => void>(() => {});
  const live = useRef({ ids, enabled, act, onCancel });
  live.current = { ids, enabled, act, onCancel };
  const put = (d: Drag | null) => {
    current.current = d;
    setDrag(d);
  };
  const cancel = () => {
    cleanup.current();
    put(null);
  };
  const baseline = useRef<string[]>([]);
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
    const d = current.current,
      others = baseline.current.filter((id) => id !== d?.id);
    const anchor = d && (others[d.index] ?? others.at(-1));
    if (
      d &&
      anchor &&
      live.current.enabled &&
      live.current.ids.includes(d.id) &&
      live.current.ids.includes(anchor)
    )
      live.current.act({
        type: "move",
        id: d.id,
        anchor,
        side: d.index === others.length ? "after" : "before",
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
    if (
      current.current &&
      (!enabled || ids.join() !== baseline.current.join())
    ) {
      cancel();
      live.current.onCancel();
    }
  }, [ids, enabled]);
  function keyboard(e: KeyboardEvent, id: string) {
    if (!enabled) return;
    const d = current.current;
    if (e.key === " ") {
      e.preventDefault();
      if (d) commit();
      else {
        baseline.current = ids;
        put({ id, index: ids.indexOf(id), keyboard: true });
      }
    } else if (d && e.key === "Escape") {
      e.preventDefault();
      cancel();
    } else if (d && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const forward = ["ArrowDown", "ArrowRight"].includes(e.key);
      put({
        ...d,
        index: Math.max(
          0,
          Math.min(ids.length - 1, d.index + (forward ? 1 : -1)),
        ),
      });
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
    baseline.current = ids;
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
    const boxes = cells.flatMap((c, i) =>
      ids[i] === id
        ? []
        : [
            {
              id: ids[i],
              left: c.x * stride,
              top: c.y * (ROW + GAP),
              width: c.w * stride - GAP,
              height: c.h * (ROW + GAP) - GAP,
            },
          ],
    );
    let x = startX,
      y = startY,
      frame = 0,
      preview: HTMLElement | undefined,
      ghost: HTMLElement | undefined;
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
      const r = grid.getBoundingClientRect(),
        index = insertion(boxes, x - r.left, y - r.top);
      if (current.current?.index !== index) put({ id, index, keyboard: false });
      preview.style.transform = `translate3d(${x - startX}px,${y - startY}px,0)`;
      frame = requestAnimationFrame(tick);
    }
    function move(ev: globalThis.PointerEvent) {
      if (ev.pointerId !== pid) return;
      x = ev.clientX;
      y = ev.clientY;
      if (!preview && Math.hypot(x - startX, y - startY) >= 5) {
        if (
          !live.current.enabled ||
          baseline.current.join() !== live.current.ids.join()
        ) {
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
        put({ id, index: ids.indexOf(id), keyboard: false });
        tick();
      }
    }
    function up(ev: globalThis.PointerEvent) {
      if (ev.pointerId === pid) {
        if (preview) {
          cancelAnimationFrame(frame);
          if (ev.clientX !== x || ev.clientY !== y) {
            const r = grid.getBoundingClientRect();
            put({
              id,
              index: insertion(boxes, ev.clientX - r.left, ev.clientY - r.top),
              keyboard: false,
            });
          }
          commit();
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
  return { drag, pointer, keyboard };
}
