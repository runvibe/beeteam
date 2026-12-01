import { useEffect, useRef } from "react";

/** The stable drop surface sits above the scroll viewport, so scroll its edges explicitly. */
export function useBoardDragScroll(enabled: boolean, refresh: (column: HTMLElement, y: number) => void) {
  const active = useRef(enabled);
  const update = useRef(refresh);
  const point = useRef<{ column: HTMLElement; x: number; y: number } | null>(null);
  const frame = useRef<number | null>(null);
  active.current = enabled;
  update.current = refresh;
  function stop() {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    point.current = null;
  }
  function tick() {
    frame.current = null;
    if (!active.current || !point.current?.column.isConnected) return;
    const { column, x, y } = point.current;
    const viewport = column.querySelector<HTMLElement>(".kanban-column-scroll");
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    if (x < rect.left || x > rect.right || y <= rect.top || y >= rect.bottom) return;
    const edge = Math.min(48, rect.height / 3);
    const delta = y < rect.top + edge ? -Math.ceil((rect.top + edge - y) / edge * 16)
      : y > rect.bottom - edge ? Math.ceil((y - rect.bottom + edge) / edge * 16) : 0;
    if (!delta) return;
    const next = Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight, viewport.scrollTop + delta));
    if (next === viewport.scrollTop) return;
    viewport.scrollTop = next;
    update.current(column, y);
    frame.current = requestAnimationFrame(tick);
  }
  useEffect(() => { if (!enabled) stop(); }, [enabled]);
  useEffect(() => stop, []);
  return {
    track(column: HTMLElement, x: number, y: number) {
      point.current = { column, x, y };
      if (active.current && frame.current === null) frame.current = requestAnimationFrame(tick);
    },
    stop,
  };
}
