import { expect, it } from "vitest";
import { insertion } from "./gesture";
it("chooses insertion from original mixed-size boxes and resolves gap ties in reading order", () => {
  const boxes = [
    { id: "a", left: 0, top: 0, width: 240, height: 372 },
    { id: "b", left: 252, top: 0, width: 492, height: 372 },
  ];
  expect(insertion(boxes, 20, 20)).toBe(0);
  expect(insertion(boxes, 235, 150)).toBe(1);
  expect(insertion(boxes, 246, 150)).toBe(1);
  expect(insertion(boxes, 730, 180)).toBe(2);
});
