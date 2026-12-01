import { describe, expect, it } from "vitest";
import { apply, initial, validate } from "./order";
import {
  fitCamera,
  visibleFreeIds,
  zoomAt,
  moveFreeCard,
  resizeFreeCard,
  freeGridBackground,
} from "./free-geometry";

const a = "00000000-0000-4000-8000-000000000001";
const b = "00000000-0000-4000-8000-000000000002";
const enter = {
  type: "setGridMode",
  mode: "free",
  activeIds: [a, b],
  columns: 2,
  width: 600,
} as const;
describe("independent free canvas", () => {
  it("keeps snapping inside valid bounds and anchors the guide to the camera", () => {
    const card = { x: 11, y: 19, w: 301, h: 201, z: 1 };
    expect(moveFreeCard(card, 1000001, -1000001)).toEqual({
      ...card,
      x: 999996,
      y: -999996,
    });
    expect(resizeFreeCard(card, 5000, 5000)).toEqual({
      ...card,
      w: 2400,
      h: 1992,
    });
    expect(resizeFreeCard(card, 1, 1)).toEqual({ ...card, w: 240, h: 180 });
    expect(freeGridBackground({ x: -25, y: 13, scale: 1.5 })).toEqual({
      backgroundSize: "18px 18px",
      backgroundPosition: "-25px 13px",
    });
    expect(freeGridBackground({ x: 0, y: 0, scale: 0.25 }).backgroundSize).toBe(
      "12px 12px",
    );
  });
  it("snaps only the edited card, allowing overlap and empty space without compaction", () => {
    const free = apply(initial(), enter);
    const neighbor = free.freeLayout!.cards[b];
    const moved = apply(free, { type: "moveFreeCard", id: a, x: 1001, y: -31 });
    expect(moved.freeLayout!.cards[a]).toMatchObject({ x: 996, y: -36 });
    expect(moved.freeLayout!.cards[b]).toEqual(neighbor);
    const resized = apply(moved, {
      type: "resizeFreeCard",
      id: a,
      w: 457,
      h: 319,
    });
    expect(resized.freeLayout!.cards[a]).toMatchObject({
      x: 996,
      y: -36,
      w: 456,
      h: 324,
    });
    expect(resized.freeLayout!.cards[b]).toEqual(neighbor);
    expect(resized.layoutsByColumns).toEqual(free.layoutsByColumns);
    expect(resized.freeLayout!.camera).toEqual(free.freeLayout!.camera);
    const overlap = apply(resized, {
      type: "moveFreeCard",
      id: a,
      x: neighbor.x,
      y: neighbor.y,
    });
    expect(overlap.freeLayout!.cards[b]).toEqual(neighbor);
    expect(validate(overlap)).toEqual(overlap);
  });
  it("migrates the complete v2 layout once and retains absent cards", () => {
    const original = {
      ...initial(),
      schemaVersion: 2 as const,
      layoutsByColumns: {
        "2": { columns: 2, items: [{ id: a, x: 1, y: 8, w: 1, h: 8 }] },
      },
    };
    const free = apply(original, enter);
    expect(free.schemaVersion).toBe(3);
    expect(free.freeLayout?.cards[a]).toMatchObject({
      x: 306,
      y: 192,
      w: 294,
      h: 180,
    });
    const auto = apply(free, { type: "setGridMode", mode: "auto" });
    const reopened = apply(auto, { ...enter, activeIds: [b], width: 1200 });
    expect(reopened.freeLayout).toEqual(free.freeLayout);
    expect(reopened.layoutsByColumns).toEqual(original.layoutsByColumns);
  });
  it("replays camera and card intents independently against current state", () => {
    const free = apply(initial(), enter);
    const moved = apply(free, { type: "moveFreeCard", id: a, x: -20, y: -60 });
    const camera = { x: -350, y: 100, scale: 1.5 };
    const changed = apply(moved, { type: "setFreeCamera", camera });
    expect(changed.freeLayout?.cards[a]).toMatchObject({ x: -24, y: -60 });
    expect(validate(changed).freeLayout?.camera).toEqual(camera);
    expect(() =>
      validate({
        ...changed,
        freeLayout: { ...changed.freeLayout, camera: { ...camera, scale: 3 } },
      }),
    ).toThrow("invalid_layout");
    expect(
      apply(changed, { type: "resizeFreeCard", id: b, w: 440, h: 290 })
        .freeLayout?.camera,
    ).toEqual(camera);
  });
  it("keeps camera and canvas through automatic geometry writes and adds new cards without displacing saved ones", () => {
    const single = apply(initial(), { ...enter, activeIds: [a] });
    const moved = apply(single, { type: "moveFreeCard", id: a, x: 306, y: 0 });
    const added = apply(moved, { ...enter, type: "ensureFreeCards" });
    const cards = added.freeLayout!.cards;
    expect(cards[a]).toEqual(moved.freeLayout!.cards[a]);
    expect(cards[b].y).toBeGreaterThanOrEqual(cards[a].y + cards[a].h + 12);
    const resized = apply(added, {
      type: "resizeCard",
      id: b,
      columns: 2,
      activeIds: [a, b],
      w: 1,
      h: 16,
    });
    expect(validate(resized).schemaVersion).toBe(3);
    expect(resized.freeLayout).toEqual(added.freeLayout);
    expect(resized.gridMode).toBe("free");
  });
  it("fits the entire signed world and cards near coordinate limits", () => {
    for (const positions of [[-1000000, 1000000], [-1000000], [1000000]]) {
      const cards = positions.map((x) => ({ x, y: x, w: 240, h: 180, z: 1 }));
      const c = fitCamera(cards, 800, 600);
      for (const i of cards) {
        expect(i.x * c.scale + c.x).toBeGreaterThanOrEqual(48 - 1e-6);
        expect(i.y * c.scale + c.y).toBeGreaterThanOrEqual(48 - 1e-6);
        expect((i.x + i.w) * c.scale + c.x).toBeLessThanOrEqual(752 + 1e-6);
        expect((i.y + i.h) * c.scale + c.y).toBeLessThanOrEqual(552 + 1e-6);
      }
    }
  });
  it("zooms around a point and culls only visible active IDs", () => {
    const cards = apply(initial(), enter).freeLayout!.cards;
    expect(zoomAt({ x: 0, y: 0, scale: 1 }, 2, 30, 40)).toEqual({
      x: -30,
      y: -40,
      scale: 2,
    });
    expect(
      visibleFreeIds(cards, [a], { x: 10000, y: 0, scale: 1 }, 300, 300, [
        a,
        b,
      ]),
    ).toEqual([a]);
    expect(fitCamera([], 700, 400)).toEqual({ x: 0, y: 0, scale: 1 });
  });
});
