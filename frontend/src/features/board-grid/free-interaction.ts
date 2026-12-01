import {
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointer,
} from "react";
import {
  clampCamera,
  moveFreeCard,
  resizeFreeCard,
  FREE_GRID_STEP,
  type Camera,
  type FreeCard,
} from "./free-geometry";
import { guardPointerClick, threshold, type Edge } from "./surface-interaction";
import type { Operation } from "./order";

interface Draft {
  id: string;
  card: FreeCard;
  edge?: Edge;
}
export function useFreeInteraction(
  camera: Camera,
  cards: Record<string, FreeCard>,
  ids: readonly string[],
  enabled: boolean,
  act: (op: Operation) => void,
) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pan, setPan] = useState<Camera | null>(null);
  const current = useRef<Draft | null>(null);
  const session = useRef<{ id?: string; stop: () => void } | null>(null);
  const source = useRef<{
    id?: string;
    card?: FreeCard;
    camera: Camera;
  } | null>(null);
  const live = useRef({ enabled, ids, act });
  live.current = { enabled, ids, act };
  function put(d: Draft | null) {
    current.current = d;
    setDraft(d);
  }
  function cancel() {
    session.current?.stop();
    source.current = null;
    put(null);
    setPan(null);
  }
  useLayoutEffect(() => {
    const origin = source.current;
    if (!origin) return;
    const { id, card } = origin;
    if (
      camera.scale !== origin.camera.scale ||
      camera.x !== origin.camera.x ||
      camera.y !== origin.camera.y ||
      (id &&
        (!enabled ||
          !ids.includes(id) ||
          !card ||
          !cards[id] ||
          (["x", "y", "w", "h", "z"] as const).some(
            (k) => cards[id][k] !== card[k],
          )))
    )
      cancel();
  }, [enabled, ids, cards, camera]);
  useLayoutEffect(() => () => session.current?.stop(), []);
  function commit(d: Draft) {
    if (!live.current.enabled || !live.current.ids.includes(d.id)) return;
    const { id, card } = d;
    live.current.act(
      d.edge
        ? { type: "resizeFreeCard", id, w: card.w, h: card.h }
        : { type: "moveFreeCard", id, x: card.x, y: card.y },
    );
  }
  function begin(id: string, edge?: Edge) {
    if (enabled && cards[id]) {
      cancel();
      source.current = { id, card: cards[id], camera };
      put({ id, card: cards[id], edge });
    }
  }
  const keyboardId = session.current ? undefined : draft?.id;
  useLayoutEffect(() => {
    if (!keyboardId) return;
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") cancel();
    }
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [keyboardId]);
  function leaveTile(id: string | undefined) {
    if (id && !session.current && current.current?.id === id) cancel();
  }
  function keyboard(
    event: { key: string; shiftKey: boolean },
    id: string | undefined,
  ) {
    const d = current.current;
    if (event.key === "Escape" && (session.current || d)) {
      cancel();
      return true;
    }
    if (!d || d.id !== id || session.current) return false;
    if (event.key === "Enter" || event.key === " ") {
      commit(d);
      cancel();
      return true;
    }
    const step = FREE_GRID_STEP * (event.shiftKey ? 4 : 1);
    const dx =
      event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy =
      event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    if (!dx && !dy) return false;
    put({ ...d, card: delta(d.card, dx, dy, d.edge) });
    return true;
  }
  function pointer(e: ReactPointer<HTMLElement>, id?: string, edge?: Edge) {
    if (!e.isPrimary || e.button !== 0 || session.current || current.current)
      return;
    const startX = e.clientX,
      startY = e.clientY,
      pid = e.pointerId;
    const el = e.currentTarget;
    const original = id ? cards[id] : undefined;
    source.current = { id, card: original, camera };
    const touch = e.pointerType === "touch";
    let mode: "wait" | "card" | "pan" = "wait";
    let nextCamera = camera;
    let hold = 0;
    function activate(next: "pan" | "card") {
      mode = next;
      window.clearTimeout(hold);
      guardPointerClick(pid);
      try {
        el.setPointerCapture?.(pid);
      } catch {
        /* Pointer released before hold. */
      }
      if (mode === "card" && id && original) put({ id, card: original, edge });
    }
    function update(ev: PointerEvent) {
      const dx = ev.clientX - startX,
        dy = ev.clientY - startY;
      if (mode === "wait" && threshold(dx, dy))
        activate(!id || (touch && !edge) ? "pan" : "card");
      if (mode === "pan") {
        nextCamera = clampCamera({
          ...camera,
          x: camera.x + dx,
          y: camera.y + dy,
        });
        setPan(nextCamera);
      } else if (mode === "card" && id && original) {
        put({
          id,
          edge,
          card: delta(original, dx / camera.scale, dy / camera.scale, edge),
        });
      }
    }
    function move(ev: PointerEvent) {
      if (ev.pointerId === pid) update(ev);
    }
    function up(ev: PointerEvent) {
      if (ev.pointerId !== pid) return;
      update(ev);
      if (mode === "pan")
        live.current.act({ type: "setFreeCamera", camera: nextCamera });
      if (mode === "card" && current.current) commit(current.current);
      cancel();
    }
    function abort(ev: PointerEvent) {
      if (ev.pointerId === pid) cancel();
    }
    function lostCapture(ev: PointerEvent) {
      if (ev.target === el) abort(ev);
    }
    function escape(ev: KeyboardEvent) {
      if (ev.key === "Escape") {
        cancel();
      }
    }
    function stop() {
      window.clearTimeout(hold);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", abort);
      el.removeEventListener("lostpointercapture", lostCapture);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", cancel);
      session.current = null;
      if (el.hasPointerCapture?.(pid)) el.releasePointerCapture(pid);
    }
    session.current = { id, stop };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", abort);
    el.addEventListener("lostpointercapture", lostCapture);
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", cancel);
    if (id && touch && !edge)
      hold = window.setTimeout(() => activate("card"), 250);
  }
  return {
    draft,
    pan,
    pointer,
    keyboard,
    leaveTile,
    begin,
    busy: () => !!(session.current || current.current),
  };
}
function delta(card: FreeCard, dx: number, dy: number, edge?: Edge): FreeCard {
  return edge
    ? resizeFreeCard(
        card,
        card.w + (edge === "bottom" ? 0 : dx),
        card.h + (edge === "right" ? 0 : dy),
      )
    : moveFreeCard(card, card.x + dx, card.y + dy);
}
