import type { Endpoint, Frame, ObjectBuffer, Point, TargetRef } from "./types";
export type TargetState = {
  state: "visible" | "filtered" | "loading" | "unavailable";
  frame?: Frame;
};
export type TargetRegistry = { resolve: (target: TargetRef) => TargetState };
export function anchorPoint(
  frame: Frame,
  side: "top" | "right" | "bottom" | "left",
  offset: number,
): Point {
  return {
    x:
      frame.x +
      (side === "left" ? 0 : side === "right" ? frame.w : frame.w * offset),
    y:
      frame.y +
      (side === "top" ? 0 : side === "bottom" ? frame.h : frame.h * offset),
  };
}
export function resolveEndpoint(e: Endpoint, registry: TargetRegistry) {
  if (e.kind === "free") return { point: e.point, state: "visible" as const };
  const target = registry.resolve(e.target);
  return {
    point: target.frame
      ? anchorPoint(target.frame, e.anchor.side, e.anchor.offset)
      : e.fallback,
    state: target.state,
  };
}
export function resolveConnector(
  b: Extract<ObjectBuffer, { kind: "arrow" | "connector" }>,
  registry: TargetRegistry,
) {
  const a = resolveEndpoint(b.geometry.start, registry),
    z = resolveEndpoint(b.geometry.end, registry);
  const points = [a.point];
  if (b.geometry.route === "elbow") {
    const horizontal =
      b.geometry.start.kind === "free" ||
      ["left", "right"].includes(b.geometry.start.anchor.side);
    if (horizontal) {
      const x = (a.point.x + z.point.x) / 2;
      points.push({ x, y: a.point.y }, { x, y: z.point.y });
    } else {
      const y = (a.point.y + z.point.y) / 2;
      points.push({ x: a.point.x, y }, { x: z.point.x, y });
    }
  }
  points.push(z.point);
  const x = Math.min(...points.map((p) => p.x)),
    y = Math.min(...points.map((p) => p.y));
  return {
    points,
    start: a,
    end: z,
    visibility:
      a.state === "filtered" || z.state === "filtered"
        ? "filtered"
        : a.state === "loading" || z.state === "loading"
          ? "loading"
          : "visible",
    frame: {
      x,
      y,
      w: Math.max(12, Math.max(...points.map((p) => p.x)) - x),
      h: Math.max(12, Math.max(...points.map((p) => p.y)) - y),
      z: b.geometry.z,
    },
  };
}
