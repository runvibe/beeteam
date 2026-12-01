import { expect, it } from "vitest";
import { apply, initial, validate } from "./order";
import { layoutForColumns, narrowLargeIds } from "./preference-layout";
import { preview } from "./layout-engine";

const [a, b, c] = [1, 2, 3].map(
  (n) => "00000000-0000-7000-8000-00000000000" + n,
);
it("projects legacy presets without writing or losing archived sizes", () => {
  const p = apply(initial(), { type: "select", view: "grid" });
  p.orderedCardIds = [a, b, c];
  p.sizeByCardId = { [a]: "medium", [b]: "large", [c]: "large" };
  const layout = layoutForColumns(p, [b, a], 2);
  expect(layout).toEqual([
    { id: a, x: 0, y: 0, w: 1, h: 16 },
    { id: b, x: 0, y: 16, w: 2, h: 16 },
  ]);
  expect(p.schemaVersion).toBe(1);
  const next = apply(p, {
    type: "moveCard",
    id: b,
    x: 0,
    y: 48,
    columns: 2,
    activeIds: [a, b],
  });
  expect(layoutForColumns(next, [a, b], 2)).toEqual(
    preview(layout, { type: "move", id: b, x: 0, y: 48 }, 2),
  );
  expect(next.sizeByCardId[c]).toBe("large");
  expect(next.selectedView).toBe("grid");
  expect(validate(next)).toEqual(next);
  layoutForColumns(next, [a, b], 1);
  expect(Object.keys(next.layoutsByColumns!)).toEqual(["2"]);
});
it("keeps archived geometry out of compaction and widths independent", () => {
  const p = apply(initial(), {
    type: "resizeCard",
    id: a,
    w: 2,
    h: 20,
    columns: 2,
    activeIds: [a, b],
  });
  const archived = p.layoutsByColumns![2].items.find((i) => i.id === a);
  const next = apply(p, {
    type: "moveCard",
    id: b,
    x: 0,
    y: 0,
    columns: 2,
    activeIds: [b],
  });
  expect(next.layoutsByColumns![2].items).toContainEqual(archived);
  expect(layoutForColumns(next, [b], 2)[0].y).toBe(0);
  const narrow = apply(next, {
    type: "resizeCard",
    id: b,
    w: 1,
    h: 24,
    columns: 1,
    activeIds: [b],
  });
  expect(narrow.layoutsByColumns![2]).toEqual(next.layoutsByColumns![2]);
  expect(layoutForColumns(narrow, [b], 1)).toEqual([
    { id: b, x: 0, y: 0, w: 1, h: 24 },
  ]);
  const restored = layoutForColumns(validate(narrow), [a, b], 1);
  expect(restored.find((cell) => cell.id === a)).toMatchObject({ w: 1, h: 20 });
  expect(restored[1].y).toBeGreaterThanOrEqual(restored[0].y + restored[0].h);
});
it("restores a migrated Large preset at wider widths until explicitly resized", () => {
  const p = initial();
  p.sizeByCardId[a] = "large";
  const activeIds = [a, b];
  const narrow = apply(p, {
    type: "moveCard",
    id: b,
    x: 0,
    y: 32,
    columns: 1,
    activeIds,
  });
  expect(
    layoutForColumns(validate(narrow), activeIds, 2).find((i) => i.id === a),
  ).toMatchObject({ w: 2, h: 16 });
  const resized = apply(narrow, {
    type: "resizeCard",
    preset: true,
    id: a,
    w: 1,
    h: 16,
    columns: 1,
    activeIds,
  });
  expect(
    layoutForColumns(validate(resized), activeIds, 2).find((i) => i.id === a),
  ).toMatchObject({ w: 1, h: 16 });
});

it("fits the Large shortcut at the right border and remembers its intent at one column", () => {
  const activeIds = [a, b],
    preset = {
      type: "resizeCard",
      preset: true,
      id: b,
      w: 2,
      h: 16,
      activeIds,
    } as const;
  const wide = apply(initial(), { ...preset, columns: 2 });
  expect(
    layoutForColumns(wide, activeIds, 2).find((c) => c.id === b),
  ).toMatchObject({ x: 0, w: 2, h: 16 });
  const narrow = apply(initial(), { ...preset, columns: 1 });
  expect(narrowLargeIds(validate(narrow), 1).has(b)).toBe(true);
  expect(
    layoutForColumns(narrow, activeIds, 3).find((c) => c.id === b),
  ).toMatchObject({ w: 2, h: 16 });
  const direct = apply(narrow, {
    ...preset,
    preset: undefined,
    w: 1,
    columns: 1,
  });
  expect(direct).toBe(narrow);
  expect(narrowLargeIds(validate(direct), 1).has(b)).toBe(true);
  expect(
    layoutForColumns(direct, activeIds, 3).find((c) => c.id === b),
  ).toMatchObject({ w: 2, h: 16 });
  const medium = apply(narrow, { ...preset, w: 1, columns: 1 });
  expect(narrowLargeIds(validate(medium), 1).has(b)).toBe(false);
});

it("preserves pinned gaps both during and after a stationary or clamped edge resize", () => {
  const p = apply(initial(), {
    type: "moveCard",
    id: a,
    x: 0,
    y: 24,
    columns: 1,
    activeIds: [a],
  });
  const activeIds = [a, b],
    base = layoutForColumns(p, activeIds, 1);
  expect(base.map((c) => c.y)).toEqual([24, 32]);
  for (const w of [1, 2]) {
    const shown = preview(base, { type: "resize", id: b, w, h: 8 }, 1);
    const committed = apply(p, {
      type: "resizeCard",
      id: b,
      w,
      h: 8,
      columns: 1,
      activeIds,
    });
    expect(shown).toEqual(base);
    expect(layoutForColumns(committed, activeIds, 1)).toEqual(shown);
    expect(committed).toBe(p);
  }
});
