import { fastVerticalCompactor } from "react-grid-layout/extras";

export interface LayoutItem {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Layout = LayoutItem[];
export type LayoutOperation =
  | { type: "move"; id: string; x: number; y: number; snapWidth?: number }
  | { type: "resize"; id: string; w: number; h: number; preset?: true };

function integer(value: number, minimum: number, maximum: number) {
  return Number.isFinite(value)
    ? Math.max(minimum, Math.min(maximum, Math.round(value)))
    : minimum;
}

function compact(
  layout: readonly LayoutItem[],
  columns: number,
  operation?: LayoutOperation,
): Layout {
  const count = Math.max(1, Math.floor(columns) || 1);
  const prior = new Map(layout.map((item, index) => [item.id, index]));
  const items = layout.map((item) => {
    const active = operation?.id === item.id ? operation : undefined;
    const resize = active?.type === "resize" ? active : undefined;
    const move = active?.type === "move" ? active : undefined;
    const x = integer(move?.x ?? item.x, 0, count - 1);
    const w = integer(
      resize?.w ?? item.w,
      1,
      resize && !resize.preset ? count - x : count,
    );
    return {
      i: item.id,
      x: Math.min(x, count - w),
      y: integer(move?.y ?? item.y, 0, Number.MAX_SAFE_INTEGER - 64),
      w,
      h: integer(resize?.h ?? item.h, 8, 64),
      static: Boolean(active),
    };
  });
  return fastVerticalCompactor
    .compact(items, count)
    .map(({ i: id, x, y, w, h }) => ({ id, x, y, w, h }))
    .sort(
      (a, b) =>
        a.y - b.y ||
        a.x - b.x ||
        prior.get(a.id)! - prior.get(b.id)! ||
        a.id.localeCompare(b.id),
    );
}

/** Compact a display projection without changing the canonical model. */
export function project(
  layout: readonly LayoutItem[],
  columns: number,
): Layout {
  return compact(layout, columns);
}

/** Preview and commit use the same full-model calculation, independent of mounted cards. */
export function preview(
  layout: readonly LayoutItem[],
  operation: LayoutOperation,
  columns: number,
): Layout {
  const active = layout.find((item) => item.id === operation.id);
  if (!active) return [...layout];
  if (
    operation.type === "resize" &&
    !operation.preset &&
    integer(operation.w, 1, Math.max(1, columns - active.x)) === active.w &&
    integer(operation.h, 8, 64) === active.h
  )
    return [...layout];

  if (operation.type === "move" && operation.snapWidth && layout.length > 1) {
    const { x, y, snapWidth } = operation;
    const stepX = (snapWidth + 12) / columns;
    let closest = Infinity;
    let position = { x: active.x, y: active.y };
    const neighbors = compact(
      layout.filter((n) => n.id !== active.id),
      columns,
    );
    for (const n of neighbors) {
      const alignedX = Math.max(n.x - active.w + 1, Math.min(x, n.x + n.w - 1));
      const alignedY = Math.max(n.y - active.h + 1, Math.min(y, n.y + n.h - 1));
      for (const [cx, cy] of [
        [alignedX, n.y + n.h],
        [alignedX, n.y - active.h],
        [n.x - active.w, alignedY],
        [n.x + n.w, alignedY],
        [n.x, n.y],
      ]) {
        if (cx < 0 || cx + active.w > columns || cy < 0) continue;
        const distance = Math.hypot((cx - x) * stepX, (cy - y) * 24);
        if (distance < closest) {
          closest = distance;
          position = { x: cx, y: cy };
        }
      }
    }
    return compact([...neighbors, active], columns, {
      ...operation,
      ...position,
    });
  }
  return compact(layout, columns, operation);
}
