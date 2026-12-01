import { describe, expect, it } from "vitest";
import { preview, project, type LayoutItem } from "./layout-engine";

const item = (id: string, x = 0, y = 0): LayoutItem => ({
  id,
  x,
  y,
  w: 1,
  h: 8,
});

describe("complete board geometry", () => {
  it("pins a move and pushes its collision, leaving the source unchanged", () => {
    const input = [item("a"), item("b", 1)];
    const move = { type: "move", id: "a", x: 1, y: 0 } as const;
    expect(preview(input, move, 2)).toEqual([item("a", 1), item("b", 1, 8)]);
    expect(preview(input, move, 2)).toEqual(preview(input, move, 2));
    expect(input).toEqual([item("a"), item("b", 1)]);
  });
  it("expands into adjacent columns and closes gaps after shrinking", () => {
    const input = [item("a"), item("b", 1)];
    const expanded = preview(
      input,
      { type: "resize", id: "a", w: 10, h: 100 },
      2,
    );
    expect(expanded).toEqual([{ ...item("a"), w: 2, h: 64 }, item("b", 1, 64)]);
    expect(
      preview(expanded, { type: "resize", id: "a", w: 0, h: 1 }, 2),
    ).toEqual(input);
  });
  it("uses prior order for ties and clamps a projection without mutating canonical dimensions", () => {
    const input = [item("z", 2), item("a", 2)];
    expect(project(input, 1)).toEqual([item("z"), item("a", 0, 8)]);
    expect(input[0].x).toBe(2);
    expect(preview(input, { type: "move", id: "gone", x: 0, y: 0 }, 2)).toEqual(
      input,
    );
  });
  it("retains every offscreen item on a thousand-card board", () => {
    const board = Array.from({ length: 1000 }, (_, i) =>
      item(String(i), i % 4, Math.floor(i / 4) * 8),
    );
    const result = preview(board, { type: "move", id: "999", x: 0, y: 0 }, 4);
    expect(new Set(result.map(({ id }) => id))).toEqual(
      new Set(board.map(({ id }) => id)),
    );
    const bottoms = [0, 0, 0, 0];
    for (const cell of result) {
      expect(cell.y).toBeGreaterThanOrEqual(bottoms[cell.x]);
      bottoms[cell.x] = cell.y + cell.h;
    }
  });
});
