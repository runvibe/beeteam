import type { Size } from "./order";
export const GAP = 12,
  ROW = 12,
  STEP = GAP + ROW;
export const columns = (width: number, viewport: number) =>
  viewport < 768 ? 1 : Math.max(1, Math.floor((width + GAP) / (240 + GAP)));
export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}
export function pack(sizes: Size[], count: number): Cell[] {
  const occupied = Array<number>(count).fill(0);
  let x = 0,
    y = 0;
  return sizes.map((size) => {
    const w = size === "large" ? Math.min(2, count) : 1,
      h = size === "small" ? 1 : 2;
    while (
      x + w > count ||
      occupied.slice(x, x + w).some((until) => until > y)
    ) {
      if (++x >= count) {
        x = 0;
        y++;
      }
    }
    const cell = { x, y, w, h };
    occupied.fill(y + h, x, x + w);
    x += w;
    return cell;
  });
}
