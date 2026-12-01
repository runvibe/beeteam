import { expect, it } from "vitest";
import { preview } from "./layout-engine";
it("attaches a distant automatic drop to a neighbor", () => {
  const cells = [
    { id: "a", x: 0, y: 0, w: 1, h: 8 },
    { id: "b", x: 1, y: 0, w: 1, h: 8 },
  ];
  expect(
    preview(
      cells,
      { type: "move", id: "b", x: 1, y: 500, snapWidth: 800 },
      2,
    ).find((c) => c.id === "b")?.y,
  ).toBeLessThanOrEqual(8);
});
it("closes the gap left when moving the first card to the end of a column", () => {
  const cells = [
    { id: "a", x: 0, y: 0, w: 1, h: 8 },
    { id: "b", x: 0, y: 8, w: 1, h: 8 },
  ];
  const result = preview(
    cells,
    { type: "move", id: "a", x: 0, y: 500, snapWidth: 400 },
    1,
  );
  expect(result.map((c) => [c.id, c.y])).toEqual([
    ["b", 0],
    ["a", 8],
  ]);
});
