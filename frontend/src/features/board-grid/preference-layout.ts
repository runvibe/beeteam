import { pack } from "./layout";
import { preview, project, type Layout } from "./layout-engine";
import type { Preferences } from "./order";

export interface Variant {
  columns: number;
  items: Layout;
  clampedLargeIds?: string[];
}
export type GeometryOperation = {
  id: string;
  columns: number;
  activeIds: readonly string[];
} & (
  | { type: "moveCard"; x: number; y: number }
  | { type: "resizeCard"; w: number; h: number }
);

function legacy(
  p: Preferences,
  ids: readonly string[],
  columns: number,
): Layout {
  const cells = pack(
    ids.map((id) => p.sizeByCardId[id] ?? "small"),
    columns,
  );
  return cells.map((cell, i) => ({
    ...cell,
    id: ids[i],
    y: cell.y * 8,
    h: cell.h * 8,
  }));
}

function sourceVariant(p: Preferences, columns: number): Variant | undefined {
  const variants = p.layoutsByColumns ?? {};
  return (
    variants[columns] ??
    Object.values(variants).sort(
      (a, b) =>
        Math.abs(a.columns - columns) - Math.abs(b.columns - columns) ||
        b.columns - a.columns,
    )[0]
  );
}

export function layoutForColumns(
  p: Preferences,
  activeIds: readonly string[],
  columns: number,
): Layout {
  if (!Number.isSafeInteger(columns) || columns < 1)
    throw new Error("layout_width_unmeasured");
  const active = new Set(activeIds);
  const ids = [
    ...new Set([
      ...p.orderedCardIds.filter((id) => active.has(id)),
      ...activeIds,
    ]),
  ];
  const source = sourceVariant(p, columns);
  if (!source) return legacy(p, ids, columns);
  const known = source.items.filter((item) => active.has(item.id));
  const existing = new Set(known.map((item) => item.id));
  const added = legacy(
    p,
    ids.filter((id) => !existing.has(id)),
    columns,
  );
  const bottom = known.reduce((max, item) => Math.max(max, item.y + item.h), 0);
  const items = [
    ...known,
    ...added.map((item) => ({ ...item, y: item.y + bottom })),
  ];
  if (source.columns !== columns) {
    const clamped = new Set(source.clampedLargeIds);
    return project(
      items.map((item) => (clamped.has(item.id) ? { ...item, w: 2 } : item)),
      columns,
    );
  }
  // Restored cards can overlap cells used while they were archived.
  const occupied = new Map<number, number>();
  const sorted = items.sort((a, b) => a.y - b.y || a.x - b.x);
  for (const item of sorted) {
    for (let x = item.x; x < item.x + item.w; x++) {
      if ((occupied.get(x) ?? 0) > item.y) return project(items, columns);
      occupied.set(x, item.y + item.h);
    }
  }
  return sorted;
}

export function applyGeometry(
  p: Preferences,
  op: GeometryOperation,
): Preferences {
  const active = new Set(op.activeIds);
  if (!active.has(op.id)) return p;
  const items = preview(
    layoutForColumns(p, op.activeIds, op.columns),
    op.type === "moveCard"
      ? { ...op, type: "move" }
      : { ...op, type: "resize" },
    op.columns,
  );
  const retained =
    p.layoutsByColumns?.[op.columns]?.items.filter(
      (item) => !active.has(item.id),
    ) ?? [];
  const source = sourceVariant(p, op.columns);
  const clamped = new Set(source?.clampedLargeIds);
  if (op.columns === 1) {
    const known = new Map(source?.items.map((item) => [item.id, item]));
    for (const item of items) {
      const previous = known.get(item.id);
      if (p.sizeByCardId[item.id] === "large" && (!previous || previous.w >= 2))
        clamped.add(item.id);
    }
    if (op.type === "resizeCard") clamped.delete(op.id);
  }
  const variant: Variant = {
    columns: op.columns,
    items: [...items, ...retained],
  };
  if (op.columns === 1 && clamped.size) variant.clampedLargeIds = [...clamped];
  return {
    ...p,
    schemaVersion: 2,
    layoutsByColumns: {
      ...p.layoutsByColumns,
      [op.columns]: variant,
    },
    revision: p.revision + 1,
  };
}
