import { useLayoutEffect, useRef, type RefObject } from "react";
import type { LayoutItem } from "./layout-engine";
import { GAP, STEP } from "./layout";

/** Inert copies animate across the grid while real targets retain their final geometry. */
export function useAutoAnimation(
  list: RefObject<HTMLUListElement | null>,
  model: Map<string, LayoutItem>,
  moving: string | undefined,
  count: number,
) {
  const previous = useRef({ model, moving });
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { model, moving };
    const grid = list.current;
    if (
      !grid ||
      !(before.moving || moving) ||
      !grid.animate ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const panel = grid.parentElement!;
    const stride = (grid.clientWidth + GAP) / count;
    const stop: Array<() => void> = [];
    for (const item of Array.from(grid.children)) {
      const tile = item as HTMLElement,
        id = tile.dataset.id;
      if (!id || id === moving || id === before.moving) continue;
      const a = before.model.get(id),
        b = model.get(id);
      if (!a || !b || (a.x === b.x && a.y === b.y)) continue;
      const copy = tile.cloneNode(true) as HTMLElement;
      copy.removeAttribute("data-id");
      copy.inert = true;
      copy.setAttribute("aria-hidden", "true");
      Object.assign(copy.style, {
        position: "absolute",
        left: grid.offsetLeft + b.x * stride + "px",
        top: grid.offsetTop + b.y * STEP + "px",
        width: tile.offsetWidth + "px",
        height: tile.offsetHeight + "px",
        pointerEvents: "none",
        zIndex: 1,
      });
      panel.append(copy);
      tile.style.opacity = "0";
      const animation = copy.animate(
        [
          {
            transform: `translate(${(a.x - b.x) * stride}px,${(a.y - b.y) * STEP}px)`,
          },
          { transform: "translate(0,0)" },
        ],
        { duration: 180, easing: "ease-out" },
      );
      const clear = () => {
        copy.remove();
        tile.style.opacity = "";
      };
      animation.onfinish = clear;
      stop.push(() => {
        animation.cancel();
        clear();
      });
    }
    return () => stop.forEach((f) => f());
  }, [model, moving, count, list]);
}
