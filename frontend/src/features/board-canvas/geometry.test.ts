import { it, expect } from "vitest";
import { simplifyStroke, strokePath } from "./stroke-geometry";
import { resolveEndpoint, resolveConnector } from "./connector-resolution";
import { CanvasToolController } from "./tool-controller";
import { defaultObjectStyle, type ObjectBuffer } from "./types";
it("preserves a point and pressure extrema while simplifying a straight stroke", () => {
  expect(simplifyStroke([[1, 1, 0.5]], 0.5)).toHaveLength(1);
  expect(
    simplifyStroke(
      [
        [0, 0, 0],
        [1, 0, 1],
        [2, 0, 0],
      ],
      0.5,
    ),
  ).toHaveLength(3);
  expect(
    strokePath(
      {
        frame: { x: 0, y: 0, w: 12, h: 12, z: 0 },
        samples: [[0.5, 0.5, 0.5]],
        renderVersion: 1,
      },
      2,
    ),
  ).toContain("a");
});
it("resolves a binding against each local layout and distinguishes filters", () => {
  const endpoint = {
    kind: "bound",
    target: { kind: "note", id: "n" },
    anchor: { side: "right", offset: 0.5 },
    fallback: { x: 0, y: 0 },
  } as const;
  const a = {
    resolve: () => ({
      state: "visible" as const,
      frame: { x: 0, y: 0, w: 240, h: 180, z: 0 },
    }),
  };
  const b = {
    resolve: () => ({
      state: "visible" as const,
      frame: { x: 600, y: 0, w: 240, h: 180, z: 0 },
    }),
  };
  expect(resolveEndpoint(endpoint, a).point).toEqual({ x: 240, y: 90 });
  expect(resolveEndpoint(endpoint, b).point).toEqual({ x: 840, y: 90 });
  const line = {
    kind: "connector",
    geometry: {
      start: endpoint,
      end: { kind: "free", point: { x: 120, y: 120 } },
      route: "straight",
      z: 0,
    },
    style: defaultObjectStyle,
  } as ObjectBuffer;
  expect(
    resolveConnector(
      line as Extract<ObjectBuffer, { kind: "arrow" | "connector" }>,
      { resolve: () => ({ state: "filtered" }) },
    ).visibility,
  ).toBe("filtered");
});
it("cancels incomplete gestures and never snaps pen samples to the grid", () => {
  const tool = new CanvasToolController();
  tool.begin(
    "pen",
    1,
    { x: 1, y: 2 },
    { x: 1, y: 2 },
    defaultObjectStyle,
    0,
    0.5,
  );
  tool.move(1, { x: 3, y: 4 }, { x: 3, y: 4 }, 0.7);
  expect(tool.samples[1]).toEqual([3, 4, 0.7]);
  tool.cancel();
  expect(tool.finish(1)).toBeNull();
  tool.begin(
    "shape",
    2,
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    defaultObjectStyle,
    0,
    0.5,
  );
  tool.move(2, { x: 120, y: 120 }, { x: 120, y: 120 }, 0.5);
  expect(tool.finish(2)?.kind).toBe("shape");
});
