export type Size = "small" | "medium" | "large";
export type View = "kanban" | "grid";
export interface Preferences {
  schemaVersion: 1;
  selectedView: View;
  orderedCardIds: string[];
  sizeByCardId: Record<string, Size>;
  revision: number;
}
export type Operation =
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
export function validate(value: unknown): Preferences {
  const p = value as Preferences | undefined;
  if (
    !p ||
    p.schemaVersion !== 1 ||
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
  )
    return initial();
  return p;
}
export function apply(p: Preferences, op: Operation): Preferences {
  let next: Preferences;
  switch (op.type) {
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
