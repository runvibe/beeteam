import type { LayoutItem, LayoutOperation } from "./layout-engine";

export type Edge = "right" | "bottom" | "corner";
const interactive = [
  "a",
  "button",
  "input",
  "textarea",
  "select",
  "label",
  "summary",
  "[contenteditable]:not([contenteditable=false])",
  "[data-no-drag]",
  ...[
    "button",
    "link",
    "textbox",
    "checkbox",
    "radio",
    "switch",
    "slider",
    "spinbutton",
    "combobox",
    "listbox",
    "option",
    "menuitem",
    "menuitemradio",
    "menuitemcheckbox",
    "tab",
    "treeitem",
    "scrollbar",
    "searchbox",
    "gridcell",
  ].map((role) => `[role~="${role}"]`),
].join(",");
export function surfaceTarget(target: EventTarget | null) {
  return target instanceof Element && !target.closest(interactive);
}
export function dragHandleTarget(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest("[data-grid-drag-handle]:not(:disabled)")
  );
}
export const threshold = (dx: number, dy: number) => Math.hypot(dx, dy) >= 6;
export function offsetOperation(
  cell: LayoutItem,
  dx: number,
  dy: number,
  columns: number,
  edge?: Edge,
): LayoutOperation {
  if (edge)
    return {
      type: "resize",
      id: cell.id,
      w: Math.max(
        1,
        Math.min(columns - cell.x, cell.w + (edge === "bottom" ? 0 : dx)),
      ),
      h: Math.max(8, Math.min(64, cell.h + (edge === "right" ? 0 : dy))),
    };
  return {
    type: "move",
    id: cell.id,
    x: Math.max(0, Math.min(columns - cell.w, cell.x + dx)),
    y: Math.max(0, cell.y + dy),
  };
}

/** A compatibility click can follow capture loss, cancellation or grid unmount. */
export function guardPointerClick(pointerId: number) {
  let latestRelease: number | undefined;
  let expiration: number | undefined;
  function release() {
    window.clearTimeout(expiration);
    window.removeEventListener("pointerdown", down, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", up, true);
    window.removeEventListener("click", click, true);
  }
  function down(e: PointerEvent) {
    if (e.pointerId === pointerId) release();
  }
  function up(e: PointerEvent) {
    latestRelease = e.pointerId;
    if (e.pointerId === pointerId) {
      window.clearTimeout(expiration);
      expiration = window.setTimeout(release, 1000);
    }
  }
  function click(e: MouseEvent) {
    if (e.detail === 0) return;
    // WebKit versions that emit MouseEvent clicks lack pointerId. The
    // compatibility click follows the pointerup that triggered it.
    const owner = "pointerId" in e ? e.pointerId : latestRelease;
    if (owner !== pointerId) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    release();
  }
  window.addEventListener("pointerdown", down, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
  window.addEventListener("click", click, true);
}
