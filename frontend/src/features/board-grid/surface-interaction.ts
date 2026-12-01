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
