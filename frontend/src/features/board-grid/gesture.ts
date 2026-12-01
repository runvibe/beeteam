import { useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, RefObject } from "react";
import type { Operation } from "./order";
import type { Layout, LayoutItem } from "./layout-engine";
import { GAP, STEP } from "./layout";
import {
  offsetOperation,
  surfaceTarget,
  threshold,
  type Edge,
} from "./surface-interaction";

interface Drag {
  id: string;
  dx: number;
  dy: number;
  keyboard: boolean;
  edge?: Edge;
  columns: number;
  width: number;
  anchor?: { id: string; x: number; y: number };
}
function resolve(d: Drag, cells: Layout) {
  const cell = cells.find((c) => c.id === d.id);
  if (!cell) return;
  const anchor = d.anchor && cells.find((c) => c.id === d.anchor!.id);
  if (d.anchor && !anchor) return;
  return offsetOperation(
    cell,
    anchor ? anchor.x + d.anchor!.x - cell.x : d.dx,
    anchor ? anchor.y + d.anchor!.y - cell.y : d.dy,
    d.columns,
    d.edge,
  );
}

export function useGesture(
  ids: string[],
  enabled: boolean,
  container: RefObject<HTMLUListElement | null>,
  scroller: RefObject<HTMLDivElement | null>,
  act: (op: Operation) => void,
  onCancel: () => void,
  cells: Layout,
  columns: number,
  allowed: boolean,
) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const current = useRef<Drag | null>(null),
    cleanup = useRef(() => {}),
    waiting = useRef(false);
  const live = useRef({ ids, enabled, cells, columns, allowed, act, onCancel });
  live.current = { ids, enabled, cells, columns, allowed, act, onCancel };
  function put(d: Drag | null) {
    current.current = d;
    setDrag(d);
  }
  function cancel() {
    waiting.current = false;
    cleanup.current();
    put(null);
  }
  function interrupt() {
    cancel();
    live.current.onCancel();
  }
  function valid(d: Drag) {
    return (
      live.current.allowed &&
      d.columns === live.current.columns &&
      d.width === container.current?.getBoundingClientRect().width &&
      resolve(d, live.current.cells)
    );
  }
  function commit() {
    const d = current.current;
    if (!d) return;
    const op = valid(d);
    if (!op) {
      interrupt();
      return;
    }
    if (!live.current.enabled) {
      waiting.current = true;
      cleanup.current();
      return;
    }
    const context = { columns: d.columns, activeIds: live.current.ids };
    live.current.act(
      op.type === "move"
        ? { ...op, ...context, type: "moveCard" }
        : { ...op, ...context, type: "resizeCard" },
    );
    cancel();
  }
  useLayoutEffect(() => {
    const d = current.current;
    if (!d) return;
    if (!valid(d)) interrupt();
    else if (waiting.current && enabled) commit();
  }, [allowed, enabled, ids, cells, columns]);
  useLayoutEffect(
    () => () => {
      cleanup.current();
      current.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    const grid = container.current;
    if (!grid) return;
    const observer = new ResizeObserver(() => {
      const d = current.current;
      if (d && grid.getBoundingClientRect().width !== d.width) interrupt();
    });
    observer.observe(grid);
    const touchMove = (ev: TouchEvent) => {
      if (
        current.current &&
        !current.current.keyboard &&
        !waiting.current &&
        ev.cancelable
      )
        ev.preventDefault();
    };
    grid.addEventListener("touchmove", touchMove, { passive: false });
    return () => {
      observer.disconnect();
      grid.removeEventListener("touchmove", touchMove);
    };
  }, [container]);
  useLayoutEffect(() => {
    if (!drag) return;
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      }
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [drag?.id]);
  function begin(id: string, keyboard: boolean, edge?: Edge) {
    const d = {
      id,
      keyboard,
      edge,
      dx: 0,
      dy: 0,
      columns,
      width: container.current!.getBoundingClientRect().width,
    };
    put(d);
    return d;
  }
  function shift(d: Drag, cell: LayoutItem, dx: number, dy: number) {
    if (d.dx === dx && d.dy === dy) return;
    const op = offsetOperation(cell, dx, dy, d.columns, d.edge);
    const target =
      op.type === "move" &&
      live.current.cells.find(
        (c) =>
          c.id !== d.id &&
          op.x >= c.x &&
          op.x < c.x + c.w &&
          op.y >= c.y &&
          op.y < c.y + c.h,
      );
    put({
      ...d,
      dx,
      dy,
      anchor:
        target && op.type === "move"
          ? { id: target.id, x: op.x - target.x, y: op.y - target.y }
          : undefined,
    });
  }
  function keyboard(e: KeyboardEvent, id: string) {
    if (e.target !== e.currentTarget) return;
    const d = current.current;
    if (!d && enabled && e.key === " ") {
      e.preventDefault();
      begin(id, true);
      return;
    }
    if (!d?.keyboard) return;
    if (e.key === "Escape") {
      e.preventDefault();
      cancel();
      return;
    }
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      commit();
      return;
    }
    if (!e.key.startsWith("Arrow") || waiting.current) return;
    e.preventDefault();
    const op = resolve(d, cells),
      cell = cells.find((c) => c.id === d.id);
    if (!op || !cell) return;
    const dx =
      (op.type === "move" ? op.x - cell.x : op.w - cell.w) +
      Number(e.key === "ArrowRight") -
      Number(e.key === "ArrowLeft");
    const dy =
      (op.type === "move" ? op.y - cell.y : op.h - cell.h) +
      Number(e.key === "ArrowDown") -
      Number(e.key === "ArrowUp");
    shift(d, cell, dx, dy);
  }
  function pointer(e: PointerEvent<HTMLElement>, id: string, edge?: Edge) {
    if (
      !enabled ||
      current.current ||
      e.button !== 0 ||
      !e.isPrimary ||
      (!edge && !surfaceTarget(e.target)) ||
      !container.current ||
      !scroller.current
    )
      return;
    cleanup.current();
    const grid = container.current,
      panel = scroller.current,
      origin = e.currentTarget.closest("li")!,
      pid = e.pointerId;
    const rect = origin.getBoundingClientRect(),
      bounds = grid.getBoundingClientRect();
    const stride = (bounds.width + GAP) / columns,
      startX = e.clientX,
      startY = e.clientY;
    let x = startX,
      y = startY,
      frame = 0,
      timer = 0,
      active = false;
    let clone: HTMLElement | undefined, ghost: HTMLElement | undefined;
    const touch = e.pointerType === "touch";
    function activate() {
      if (
        !live.current.enabled ||
        !live.current.ids.includes(id) ||
        bounds.width !== grid.getBoundingClientRect().width
      ) {
        cancel();
        return;
      }
      active = true;
      // Guard the compatibility click even after Escape, lost capture or unmount.
      const release = () => {
        window.removeEventListener("click", block, true);
        window.removeEventListener("pointerdown", release, true);
      };
      const block = (ev: MouseEvent) => {
        if (ev.detail > 0) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
        }
        release();
      };
      window.addEventListener("click", block, true);
      window.addEventListener("pointerdown", release, true);
      origin.setPointerCapture?.(pid);
      const copy = (name: string) => {
        const el = origin.cloneNode(true) as HTMLElement;
        el.removeAttribute("data-id");
        el.inert = true;
        el.setAttribute("aria-hidden", "true");
        el.classList.add(name);
        Object.assign(el.style, {
          width: rect.width + "px",
          height: rect.height + "px",
        });
        return el;
      };
      ghost = copy("board-grid-origin");
      const box = panel.getBoundingClientRect();
      Object.assign(ghost.style, {
        position: "absolute",
        left: rect.left - box.left + panel.scrollLeft + "px",
        top: rect.top - box.top + panel.scrollTop + "px",
      });
      panel.append(ghost);
      if (!edge) {
        clone = copy("board-grid-preview");
        Object.assign(clone.style, {
          position: "fixed",
          left: rect.left + "px",
          top: rect.top + "px",
        });
        document.body.append(clone);
      }
      begin(id, false, edge);
      tick();
    }
    let lastDx = NaN,
      lastDy = NaN;
    function update() {
      const d = current.current,
        r = grid.getBoundingClientRect();
      if (
        !d ||
        !live.current.allowed ||
        r.width !== d.width ||
        d.columns !== live.current.columns
      ) {
        interrupt();
        return false;
      }
      const dx = Math.round((x - startX + bounds.left - r.left) / stride),
        dy = Math.round((y - startY + bounds.top - r.top) / STEP);
      if (dx !== lastDx || dy !== lastDy) {
        const cell = live.current.cells.find((c) => c.id === id);
        if (!cell) {
          interrupt();
          return false;
        }
        shift(d, cell, dx, dy);
        lastDx = dx;
        lastDy = dy;
      }
      if (clone)
        clone.style.transform = `translate3d(${x - startX}px,${y - startY}px,0)`;
      return true;
    }
    function tick() {
      const b = panel.getBoundingClientRect();
      const scroll =
        y < b.top + 48
          ? (y - b.top - 48) / 4
          : y > b.bottom - 48
            ? (y - b.bottom + 48) / 4
            : 0;
      panel.scrollTop += Math.max(-24, Math.min(24, Math.round(scroll)));
      if (update()) frame = requestAnimationFrame(tick);
    }
    function move(ev: globalThis.PointerEvent) {
      if (ev.pointerId !== pid) return;
      x = ev.clientX;
      y = ev.clientY;
      if (!active && threshold(x - startX, y - startY)) {
        if (touch) cancel();
        else activate();
      }
    }
    function up(ev: globalThis.PointerEvent) {
      if (ev.pointerId !== pid) return;
      x = ev.clientX;
      y = ev.clientY;
      if (active) {
        if (update()) commit();
      } else cancel();
    }
    function lost(ev: globalThis.PointerEvent) {
      if (ev.pointerId === pid) cancel();
    }
    function escape(ev: globalThis.KeyboardEvent) {
      if (ev.key === "Escape") {
        ev.preventDefault();
        cancel();
      }
    }

    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", lost, true);
    origin.addEventListener("lostpointercapture", lost);
    window.addEventListener("keydown", escape, true);

    cleanup.current = () => {
      cleanup.current = () => {};
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      clone?.remove();
      ghost?.remove();
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", lost, true);
      origin.removeEventListener("lostpointercapture", lost);
      window.removeEventListener("keydown", escape, true);
      if (origin.hasPointerCapture?.(pid)) origin.releasePointerCapture(pid);
    };
    if (edge) activate();
    else if (touch) timer = window.setTimeout(activate, 250);
  }
  return {
    drag,
    operation: drag && resolve(drag, cells),
    keyboard,
    pointer,
    begin,
  };
}
