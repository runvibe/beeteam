import type {
  ReactNode,
  KeyboardEvent,
  PointerEvent,
  DragEvent,
  ClipboardEvent,
} from "react";
import { useLayoutEffect, useRef, useState } from "react";
import type { BoardCard } from "@/api/notes";
import { locale, t } from "@/i18n";
import { entity } from "./data";
import {
  clampCamera,
  fitCamera,
  freeGridBackground,
  visibleFreeIds,
  zoomAt,
  type FreeLayout,
  type Camera,
} from "./free-geometry";
import { useFreeInteraction } from "./free-interaction";
import {
  surfaceTarget,
  dragHandleTarget,
  type Edge,
} from "./surface-interaction";
import { GridCard } from "./grid-card";
import type { Operation } from "./order";

export type CanvasContext = {
  camera: Camera;
  cards: FreeLayout["cards"];
  viewport: HTMLDivElement | null;
};
export type CanvasBridge = {
  complete: boolean;
  frames: import("./free-geometry").FreeCard[];
  placing: boolean;
  create: (x: number, y: number) => void;
  controls: (center: () => void) => ReactNode;
  render: (camera: Camera, cards: FreeLayout["cards"]) => ReactNode;
  key: (e: KeyboardEvent) => void;
  doubleClick?: boolean;
  pointer?: (
    phase: "down" | "move" | "up" | "cancel",
    e: PointerEvent<HTMLDivElement>,
    context: CanvasContext,
  ) => void;
  drop?: (e: DragEvent<HTMLDivElement>, context: CanvasContext) => void;
  paste?: (e: ClipboardEvent<HTMLDivElement>, context: CanvasContext) => void;
};
export function FreeCanvas({
  layout,
  ids,
  byId,
  statuses,
  complete,
  enabled,
  act,
  texts,
}: {
  texts?: CanvasBridge;
  layout: FreeLayout;
  ids: string[];
  byId: Map<string, BoardCard>;
  complete: boolean;
  statuses: Map<string, string>;
  enabled: boolean;
  act: (op: Operation) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [focus, setFocus] = useState("");
  const [wheelCamera, setWheelCamera] = useState<Camera | null>(null);
  const pendingWheel = useRef<Camera | null>(null);
  const timer = useRef(0);
  function flushWheel() {
    window.clearTimeout(timer.current);
    const next = pendingWheel.current;
    pendingWheel.current = null;
    if (next) act({ type: "setFreeCamera", camera: next });
    setWheelCamera(null);
  }
  const gesture = useFreeInteraction(
    wheelCamera ?? layout.camera,
    layout.cards,
    ids,
    enabled,
    act,
  );
  const camera = gesture.pan ?? wheelCamera ?? layout.camera;
  const latest = useRef(camera);
  latest.current = camera;
  function save(c: Camera, wheel = false) {
    if (gesture.busy()) return;
    latest.current = clampCamera(c);
    window.clearTimeout(timer.current);
    if (wheel) {
      pendingWheel.current = latest.current;
      setWheelCamera(latest.current);
      timer.current = window.setTimeout(flushWheel, 120);
    } else {
      pendingWheel.current = null;
      setWheelCamera(null);
      act({ type: "setFreeCamera", camera: latest.current });
    }
  }
  const saveRef = useRef(save);
  saveRef.current = save;
  useLayoutEffect(() => {
    const el = viewport.current!;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    function wheel(e: WheelEvent) {
      if ((e.target as HTMLElement).closest("textarea,[data-text-toolbar]"))
        return;
      e.preventDefault();
      const c = latest.current,
        r = el.getBoundingClientRect();
      const unit =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      saveRef.current(
        e.ctrlKey || e.metaKey
          ? zoomAt(
              c,
              c.scale * Math.exp(-e.deltaY * unit * 0.002),
              e.clientX - r.left,
              e.clientY - r.top,
            )
          : { ...c, x: c.x - e.deltaX * unit, y: c.y - e.deltaY * unit },
        true,
      );
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      flushWheel();
      observer.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, []);
  function zoom(scale: number) {
    save(zoomAt(camera, scale, size.w / 2, size.h / 2));
  }
  function fit() {
    if (!complete || (texts && !texts.complete) || !size.w || !size.h) return;
    save(
      fitCamera(
        [
          ...ids.flatMap((id) => (layout.cards[id] ? [layout.cards[id]] : [])),
          ...(texts?.frames ?? []),
        ],
        size.w,
        size.h,
      ),
    );
  }
  const mounted = visibleFreeIds(layout.cards, ids, camera, size.w, size.h, [
    focus,
    gesture.draft?.id ?? "",
  ]);
  const liveCards = gesture.draft
    ? { ...layout.cards, [gesture.draft.id]: gesture.draft.card }
    : layout.cards;
  const context = { camera, cards: liveCards, viewport: viewport.current };
  return (
    <>
      <div className="board-free-controls">
        {texts?.controls(() =>
          texts.create(
            (size.w / 2 - camera.x) / camera.scale,
            (size.h / 2 - camera.y) / camera.scale,
          ),
        )}
        <button
          aria-label={t("boards.gridZoomOut")}
          onClick={() => zoom(camera.scale / 1.25)}
        >
          −
        </button>
        <output>
          {new Intl.NumberFormat(locale(), {
            style: "percent",
            maximumFractionDigits: 3,
          }).format(camera.scale)}
        </output>
        <button
          aria-label={t("boards.gridZoomIn")}
          onClick={() => zoom(camera.scale * 1.25)}
        >
          +
        </button>
        <button onClick={() => zoom(1)}>100%</button>
        <button
          disabled={
            !complete || (texts && !texts.complete) || !size.w || !size.h
          }
          onClick={fit}
        >
          {t("boards.gridFit")}
        </button>
      </div>
      <div
        className="board-free-viewport"
        style={freeGridBackground(camera)}
        data-active-count={ids.length}
        tabIndex={0}
        ref={viewport}
        aria-label={t("boards.gridFree")}
        onPointerDownCapture={(e) => texts?.pointer?.("down", e, context)}
        onPointerMoveCapture={(e) => texts?.pointer?.("move", e, context)}
        onPointerUpCapture={(e) => texts?.pointer?.("up", e, context)}
        onPointerCancelCapture={(e) => texts?.pointer?.("cancel", e, context)}
        onLostPointerCapture={(e) => texts?.pointer?.("cancel", e, context)}
        onDragOver={(e) => {
          if (texts?.drop && e.dataTransfer.types.includes("Files"))
            e.preventDefault();
        }}
        onDrop={(e) => texts?.drop?.(e, context)}
        onPaste={(e) => texts?.paste?.(e, context)}
        onBlurCapture={(e) => {
          const tile = (e.target as HTMLElement).closest<HTMLElement>(
            "[data-id]",
          );
          if (tile && !tile.contains(e.relatedTarget))
            gesture.leaveTile(tile.dataset.id);
          if (!e.currentTarget.contains(e.relatedTarget)) setFocus("");
        }}
        onFocusCapture={(e) =>
          setFocus(
            (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset
              .id ?? "",
          )
        }
        onDoubleClick={(e) => {
          if (
            texts &&
            texts.doubleClick !== false &&
            (e.target === e.currentTarget ||
              (e.target as HTMLElement).classList.contains("board-free-world"))
          ) {
            const r = e.currentTarget.getBoundingClientRect();
            texts.create(
              (e.clientX - r.left - camera.x) / camera.scale,
              (e.clientY - r.top - camera.y) / camera.scale,
            );
          }
        }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("[data-board-text]")) return;
          if (
            texts?.placing &&
            (e.target === e.currentTarget ||
              (e.target as HTMLElement).classList.contains("board-free-world"))
          ) {
            const r = e.currentTarget.getBoundingClientRect();
            texts.create(
              (e.clientX - r.left - camera.x) / camera.scale,
              (e.clientY - r.top - camera.y) / camera.scale,
            );
            e.preventDefault();
            return;
          }
          if (!surfaceTarget(e.target) && !dragHandleTarget(e.target)) return;
          const el = e.target as HTMLElement,
            id = el.closest<HTMLElement>("[data-id]")?.dataset.id;
          if (
            id &&
            !dragHandleTarget(e.target) &&
            !el.closest("[data-resize-edge]")
          )
            return;
          if (id && !enabled && e.pointerType !== "touch") return;
          if (pendingWheel.current) flushWheel();
          gesture.pointer(
            e,
            enabled ? id : undefined,
            el.closest<HTMLElement>("[data-resize-edge]")?.dataset
              .resizeEdge as Edge | undefined,
          );
        }}
        onKeyDown={(e) => {
          texts?.key(e);
          if (
            e.defaultPrevented ||
            (e.target as HTMLElement).closest("[data-board-text]")
          )
            return;
          if (e.ctrlKey || e.metaKey || e.altKey || !surfaceTarget(e.target))
            return;
          const id = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")
            ?.dataset.id;
          if (gesture.keyboard(e, id)) {
            e.preventDefault();
            return;
          }
          if (id && enabled && e.key === " ") {
            gesture.begin(id, e.shiftKey ? "corner" : undefined);
          } else if (e.key === "+" || e.key === "=") zoom(camera.scale * 1.25);
          else if (e.key === "-") zoom(camera.scale / 1.25);
          else if (e.key === "0") zoom(1);
          else if (e.key.toLowerCase() === "f") fit();
          else if (
            ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
          )
            save({
              ...camera,
              x:
                camera.x +
                (e.key === "ArrowLeft" ? 48 : e.key === "ArrowRight" ? -48 : 0),
              y:
                camera.y +
                (e.key === "ArrowUp" ? 48 : e.key === "ArrowDown" ? -48 : 0),
            });
          else return;
          e.preventDefault();
        }}
      >
        <ul
          className="board-free-world"
          style={{
            transform: `translate(${camera.x}px,${camera.y}px) scale(${camera.scale})`,
          }}
        >
          {texts?.render(camera, liveCards)}
          {mounted.map((id) => {
            const active = gesture.draft?.id === id;
            const c = active ? gesture.draft!.card : layout.cards[id],
              model = byId.get(id)!;
            const light = c.w * camera.scale < 72 && !active && focus !== id;
            return (
              <li
                key={id}
                className="board-grid-tile board-free-card"
                data-id={id}
                tabIndex={0}
                aria-label={entity(model).title}
                style={{
                  left: c.x,
                  top: c.y,
                  width: c.w,
                  height: c.h,
                  zIndex: active ? 2147483647 : c.z,
                }}
              >
                {light ? (
                  <span>{entity(model).title}</span>
                ) : (
                  <>
                    <GridCard
                      card={model}
                      size="custom"
                      statusName={statuses.get(entity(model).statusId)}
                      enabled={enabled}
                      tile={() =>
                        viewport.current?.querySelector<HTMLElement>(
                          `[data-id="${id}"]`,
                        ) ?? null
                      }
                      begin={(mode) =>
                        gesture.begin(
                          id,
                          mode === "resize" ? "corner" : undefined,
                        )
                      }
                    />
                    {enabled &&
                      (["right", "bottom", "corner"] as const).map((edge) => (
                        <span key={edge} aria-hidden data-resize-edge={edge} />
                      ))}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
