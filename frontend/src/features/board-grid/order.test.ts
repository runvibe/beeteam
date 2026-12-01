import { expect, it } from "vitest";
import { initial, apply, validate } from "./order";
import { columns, pack } from "./layout";
it("retains hidden IDs and sizes, moves by anchor and appends new IDs", () => {
  const [a, b, c] = [1, 2, 3].map(
    (i) => "00000000-0000-7000-8000-00000000000" + i,
  );
  let p = apply(initial(), { type: "reconcile", ids: [a, b] });
  p = apply(p, { type: "resize", id: a, size: "large" });
  p = apply(p, { type: "reconcile", ids: [b, c] });
  expect(p.orderedCardIds).toEqual([a, b, c]);
  expect(
    apply(p, { type: "move", id: c, anchor: b, side: "before" }).orderedCardIds,
  ).toEqual([a, c, b]);
  expect(validate(p)).toEqual(p);
  expect(validate({ ...p, selectedView: "bad" })).toEqual(initial());
});
it("packs stable rows with narrow large cards", () => {
  expect(columns(1000, 600)).toBe(1);
  expect(pack(["large", "small"], 1)).toEqual([
    { x: 0, y: 0, w: 1, h: 2 },
    { x: 0, y: 2, w: 1, h: 1 },
  ]);
});

it("accepts omitted Free layout in v3 Auto and rejects explicit null", () => {
  const auto = {
    ...initial(),
    schemaVersion: 3,
    gridMode: "auto",
    layoutsByColumns: {},
  };
  expect(validate(auto)).toEqual(auto);
  expect(() => validate({ ...auto, freeLayout: null })).toThrow(
    "invalid_layout",
  );
});
