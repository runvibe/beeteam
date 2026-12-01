import { GAP, STEP } from "./layout";
import { layoutForColumns } from "./preference-layout";
import {
  clampCamera,
  defaultCamera,
  normalizeFreeCard,
  moveFreeCard,
  resizeFreeCard,
  type Camera,
  type FreeCard,
  type FreeLayout,
} from "./free-geometry";
import type { Preferences } from "./order";

type Seed = { activeIds: readonly string[]; columns: number; width: number };
export type FreeOperation =
  | {type:"placeConvertedNote";id:string;frame:FreeCard}
  | { type: "setGridMode"; mode: "auto" }
  | ({ type: "setGridMode"; mode: "free" } & Seed)
  | ({ type: "ensureFreeCards" } & Seed)
  | { type: "setFreeCamera"; camera: Camera }
  | { type: "moveFreeCard"; id: string; x: number; y: number }
  | { type: "resizeFreeCard"; id: string; w: number; h: number };

function front(cards: Record<string, FreeCard>, reserve = 1): number {
  let top = 0;
  for (const c of Object.values(cards)) top = Math.max(top, c.z);
  if (top <= Number.MAX_SAFE_INTEGER - reserve) return top + 1;
  const sorted = Object.entries(cards).sort(([, a], [, b]) => a.z - b.z);
  sorted.forEach(([id, c], i) => (cards[id] = { ...c, z: i }));
  return sorted.length;
}

function seed(p: Preferences, op: Seed): FreeLayout {
  const saved = p.freeLayout;
  if (saved && op.activeIds.every((id) => saved.cards[id])) return saved;
  if (!Number.isFinite(op.width) || op.width <= 0)
    throw new Error("layout_width_unmeasured");
  const cards = { ...saved?.cards };
  const stride = (op.width + GAP) / op.columns;
  let z = front(cards, op.activeIds.length);
  const occupied = Object.values(cards);
  const fits = (c: FreeCard) =>
    occupied.every(
      (o) =>
        c.x + c.w + GAP <= o.x + 1e-8 ||
        o.x + o.w + GAP <= c.x + 1e-8 ||
        c.y + c.h + GAP <= o.y ||
        o.y + o.h + GAP <= c.y,
    );
  for (const i of layoutForColumns(p, op.activeIds, op.columns)) {
    if (cards[i.id]) continue;
    let c = normalizeFreeCard({
      x: i.x * stride,
      y: i.y * STEP,
      w: i.w * stride - GAP,
      h: i.h * STEP - GAP,
      z: z++,
    });
    if (!fits(c)) {
      const bottom = occupied.reduce(
        (max, item) => Math.max(max, item.y + item.h + GAP),
        0,
      );
      if (bottom <= 1_000_000) c = { ...c, y: bottom };
    }
    if (!fits(c)) {
      const xs = [
        ...new Set([0, ...occupied.map((o) => o.x + o.w + GAP), -1000000]),
      ];
      const ys = [
        ...new Set([0, ...occupied.map((o) => o.y + o.h + GAP), -1000000]),
      ];
      let placed = false;
      outer: for (const y of ys)
        for (const x of xs) {
          if (Math.abs(x) > 1000000 || Math.abs(y) > 1000000) continue;
          const candidate = { ...c, x, y };
          if (fits(candidate)) {
            c = candidate;
            placed = true;
            break outer;
          }
        }
      if (!placed) throw new Error("free_canvas_full");
    }
    cards[i.id] = c;
    occupied.push(c);
  }
  return { camera: saved?.camera ?? defaultCamera(), cards };
}

export function applyFree(p: Preferences, op: FreeOperation): Preferences {
  let freeLayout = p.freeLayout,
    gridMode = p.gridMode ?? "auto";
  switch (op.type) {
    case "placeConvertedNote":
      if (!freeLayout || freeLayout.cards[op.id]) return p;
      freeLayout={...freeLayout,cards:{...freeLayout.cards,[op.id]:normalizeFreeCard(op.frame)}};
      break;
    case "setGridMode":
      gridMode = op.mode;
      if (op.mode === "free") freeLayout = seed(p, op);
      break;
    case "ensureFreeCards":
      if (!freeLayout) return p;
      freeLayout = seed(p, op);
      break;
    case "setFreeCamera": {
      if (!freeLayout) return p;
      const camera = clampCamera(op.camera),
        old = freeLayout.camera;
      if (
        old.x === camera.x &&
        old.y === camera.y &&
        old.scale === camera.scale
      )
        return p;
      freeLayout = { ...freeLayout, camera };
      break;
    }
    default: {
      const c = freeLayout?.cards[op.id];
      if (!freeLayout || !c) return p;
      const cards = { ...freeLayout.cards };
      const z = front(cards);
      cards[op.id] =
        op.type === "moveFreeCard"
          ? moveFreeCard({ ...c, z }, op.x, op.y)
          : resizeFreeCard({ ...c, z }, op.w, op.h);
      freeLayout = { ...freeLayout, cards };
    }
  }
  if (gridMode === (p.gridMode ?? "auto") && freeLayout === p.freeLayout)
    return p;
  return {
    ...p,
    schemaVersion: 3,
    layoutsByColumns: p.layoutsByColumns ?? {},
    gridMode,
    freeLayout,
    revision: p.revision + 1,
  };
}
