import {
  applyGeometry,
  type GeometryOperation,
  type Variant,
} from "./preference-layout";
import { applyFree, type FreeOperation } from "./free-preferences";
import { validFreeLayout, type FreeLayout } from "./free-geometry";
export type Size = "small" | "medium" | "large";
export type View = "kanban" | "grid";
export interface Preferences {
  schemaVersion: 1 | 2 | 3;
  gridMode?: "auto" | "free";
  freeLayout?: FreeLayout;
  layoutsByColumns?: Record<string, Variant>;
  selectedView: View;
  orderedCardIds: string[];
  sizeByCardId: Record<string, Size>;
  revision: number;
}
export type Operation =
  | FreeOperation
  | GeometryOperation
  | { type: "select"; view: View }
  | { type: "resize"; id: string; size: Size }
  | { type: "move"; id: string; anchor: string; side: "before" | "after" }
  | { type: "reconcile"; ids: string[] };
export const initial = (): Preferences => ({
  schemaVersion: 1,
  selectedView: "kanban",
  orderedCardIds: [],
  sizeByCardId: {},
  revision: 0,
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const sizes: Size[] = ["small", "medium", "large"];
function validClampedIds(variant: Variant): boolean {
  const ids = variant.clampedLargeIds;
  if (ids === undefined) return true;
  if (variant.columns !== 1 || !Array.isArray(ids)) return false;
  const itemIds = new Set(variant.items.map((item) => item?.id));
  return ids.every((id) => itemIds.delete(id));
}
export function validate(value: unknown): Preferences {
  const p = value as Preferences | undefined;
  if (p && p.schemaVersion > 3) throw new Error("layout_schema_unsupported");
  if (
    (p?.schemaVersion === 2 || p?.schemaVersion === 3) &&
    (!p.layoutsByColumns ||
      Array.isArray(p.layoutsByColumns) ||
      typeof p.layoutsByColumns !== "object" ||
      !Object.entries(p.layoutsByColumns).every(
        ([key, v]) =>
          v &&
          (p.schemaVersion !== 3 ||
            Object.keys(v).every((k) =>
              ["columns", "items", "clampedLargeIds"].includes(k),
            )) &&
          String(v.columns) === key &&
          Number.isSafeInteger(v.columns) &&
          v.columns > 0 &&
          Array.isArray(v.items) &&
          validClampedIds(v) &&
          v.items.every(
            (i) =>
              i &&
              (p.schemaVersion !== 3 ||
                Object.keys(i).every((k) =>
                  ["id", "x", "y", "w", "h"].includes(k),
                )) &&
              uuid.test(i.id) &&
              [i.x, i.y, i.w, i.h].every(Number.isSafeInteger) &&
              i.x >= 0 &&
              i.y >= 0 &&
              i.w > 0 &&
              i.x + i.w <= v.columns &&
              i.h >= 8 &&
              i.h <= 64,
          ) &&
          new Set(v.items.map((i) => i.id)).size === v.items.length,
      ))
  )
    throw new Error("invalid_layout");
  if (
    !p ||
    (p.schemaVersion !== 1 && p.schemaVersion !== 2 && p.schemaVersion !== 3) ||
    !["kanban", "grid"].includes(p.selectedView) ||
    !Number.isSafeInteger(p.revision) ||
    p.revision < 0 ||
    !Array.isArray(p.orderedCardIds) ||
    !p.orderedCardIds.every((id) => typeof id === "string" && uuid.test(id)) ||
    new Set(p.orderedCardIds).size !== p.orderedCardIds.length ||
    !p.sizeByCardId ||
    typeof p.sizeByCardId !== "object" ||
    Array.isArray(p.sizeByCardId) ||
    !Object.entries(p.sizeByCardId).every(
      ([id, size]) => uuid.test(id) && sizes.includes(size),
    )
  ) {
    if (p?.schemaVersion === 2 || p?.schemaVersion === 3)
      throw new Error("invalid_layout");
    return initial();
  }
  if (
    p.schemaVersion === 3 &&
    (!Object.keys(p).every((key) =>
      [
        "schemaVersion",
        "gridMode",
        "freeLayout",
        "layoutsByColumns",
        "selectedView",
        "orderedCardIds",
        "sizeByCardId",
        "revision",
      ].includes(key),
    ) ||
      !["auto", "free"].includes(p.gridMode ?? "") ||
      (p.freeLayout === undefined
        ? p.gridMode === "free"
        : !validFreeLayout(p.freeLayout, uuid)))
  )
    throw new Error("invalid_layout");
  return p;
}
export function apply(p: Preferences, op: Operation): Preferences {
  let next: Preferences;
  switch (op.type) {
    case "placeConvertedNote":
    case "setGridMode":
    case "ensureFreeCards":
    case "setFreeCamera":
    case "moveFreeCard":
    case "resizeFreeCard":
      return applyFree(p, op);
    case "moveCard":
    case "resizeCard":
      return applyGeometry(p, op);
    case "select":
      if (p.selectedView === op.view) return p;
      next = { ...p, selectedView: op.view };
      break;
    case "resize":
      if ((p.sizeByCardId[op.id] ?? "small") === op.size) return p;
      next = { ...p, sizeByCardId: { ...p.sizeByCardId, [op.id]: op.size } };
      break;
    case "reconcile": {
      const ids = [...new Set([...p.orderedCardIds, ...op.ids])];
      if (ids.length === p.orderedCardIds.length) return p;
      next = { ...p, orderedCardIds: ids };
      break;
    }
    case "move": {
      if (
        op.id === op.anchor ||
        !p.orderedCardIds.includes(op.id) ||
        !p.orderedCardIds.includes(op.anchor)
      )
        return p;
      const ids = p.orderedCardIds.filter((id) => id !== op.id);
      ids.splice(
        ids.indexOf(op.anchor) + Number(op.side === "after"),
        0,
        op.id,
      );
      if (ids.every((id, i) => id === p.orderedCardIds[i])) return p;
      next = { ...p, orderedCardIds: ids };
      break;
    }
  }
  return { ...next, revision: p.revision + 1 };
}
