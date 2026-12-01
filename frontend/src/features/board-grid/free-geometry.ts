export interface Camera {
  x: number;
  y: number;
  scale: number;
}
export interface FreeCard {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}
export interface FreeLayout {
  camera: Camera;
  cards: Record<string, FreeCard>;
}

export const MIN_FREE_SCALE = 0.00001;
export const MAX_FREE_SCALE = 2;
export const FREE_GRID_STEP = 12;
const limit = 1_000_000;
const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number.isFinite(v) ? v : min));
export const defaultCamera = (): Camera => ({ x: 0, y: 0, scale: 1 });
export const clampCamera = (c: Camera): Camera => ({
  x: clamp(c.x, -limit, limit),
  y: clamp(c.y, -limit, limit),
  scale: clamp(c.scale, MIN_FREE_SCALE, MAX_FREE_SCALE),
});
export const normalizeFreeCard = (c: FreeCard): FreeCard => ({
  x: clamp(c.x, -limit, limit),
  y: clamp(c.y, -limit, limit),
  w: clamp(c.w, 240, 2400),
  h: clamp(c.h, 180, 2000),
  z: c.z,
});
const snap = (value: number, min: number, max: number) =>
  clamp(
    Math.round(value / FREE_GRID_STEP) * FREE_GRID_STEP,
    Math.ceil(min / FREE_GRID_STEP) * FREE_GRID_STEP,
    Math.floor(max / FREE_GRID_STEP) * FREE_GRID_STEP,
  );
export const moveFreeCard = (c: FreeCard, x: number, y: number): FreeCard => ({
  ...c,
  x: snap(x, -limit, limit),
  y: snap(y, -limit, limit),
});
export const resizeFreeCard = (
  c: FreeCard,
  w: number,
  h: number,
): FreeCard => ({
  ...c,
  w: snap(w, 240, 2400),
  h: snap(h, 180, 2000),
});
/** Coarsen only the visible guide at low zoom; placement stays on the 12px grid. */
export function freeGridBackground(camera: Camera) {
  let spacing = FREE_GRID_STEP * camera.scale;
  while (spacing < 8) spacing *= 2;
  return {
    backgroundSize: `${spacing}px ${spacing}px`,
    backgroundPosition: `${camera.x}px ${camera.y}px`,
  };
}
const within = (n: number, min: number, max: number) =>
  Number.isFinite(n) && n >= min && n <= max;
function exact(value: unknown, keys: string[]): boolean {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k))
  );
}
export function validFreeLayout(f: FreeLayout, uuid: RegExp): boolean {
  return (
    exact(f, ["camera", "cards"]) &&
    exact(f.camera, ["x", "y", "scale"]) &&
    within(f.camera.x, -limit, limit) &&
    within(f.camera.y, -limit, limit) &&
    within(f.camera.scale, MIN_FREE_SCALE, MAX_FREE_SCALE) &&
    !!f.cards &&
    typeof f.cards === "object" &&
    !Array.isArray(f.cards) &&
    Object.entries(f.cards).every(
      ([id, c]) =>
        uuid.test(id) &&
        exact(c, ["x", "y", "w", "h", "z"]) &&
        within(c.x, -limit, limit) &&
        within(c.y, -limit, limit) &&
        within(c.w, 240, 2400) &&
        within(c.h, 180, 2000) &&
        Number.isSafeInteger(c.z) &&
        c.z >= 0,
    )
  );
}
export function zoomAt(
  camera: Camera,
  scale: number,
  screenX: number,
  screenY: number,
): Camera {
  const next = clamp(scale, MIN_FREE_SCALE, MAX_FREE_SCALE);
  const ratio = next / camera.scale;
  return clampCamera({
    x: screenX - (screenX - camera.x) * ratio,
    y: screenY - (screenY - camera.y) * ratio,
    scale: next,
  });
}
export function fitCamera(
  cards: readonly FreeCard[],
  width: number,
  height: number,
): Camera {
  if (!cards.length) return defaultCamera();
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const c of cards) {
    left = Math.min(left, c.x);
    top = Math.min(top, c.y);
    right = Math.max(right, c.x + c.w);
    bottom = Math.max(bottom, c.y + c.h);
  }
  const scale = clamp(
    Math.min(
      (width - 96) / (right - left),
      (height - 96) / (bottom - top),
      right > 0 ? (width - 48 + limit) / right : Infinity,
      bottom > 0 ? (height - 48 + limit) / bottom : Infinity,
      left < 0 ? (limit - 48) / -left : Infinity,
      top < 0 ? (limit - 48) / -top : Infinity,
    ),
    MIN_FREE_SCALE,
    MAX_FREE_SCALE,
  );
  return clampCamera({
    x: (width - (right + left) * scale) / 2,
    y: (height - (top + bottom) * scale) / 2,
    scale,
  });
}
export function visibleFreeIds(
  cards: Record<string, FreeCard>,
  activeIds: readonly string[],
  camera: Camera,
  width: number,
  height: number,
  pinnedIds: readonly string[] = [],
): string[] {
  const pinned = new Set(pinnedIds);
  const pad = 240,
    { x, y, scale } = camera;
  return activeIds.filter((id) => {
    const c = cards[id];
    return (
      c &&
      (pinned.has(id) ||
        ((c.x + c.w) * scale + x >= -pad &&
          (c.y + c.h) * scale + y >= -pad &&
          c.x * scale + x <= width + pad &&
          c.y * scale + y <= height + pad))
    );
  });
}
