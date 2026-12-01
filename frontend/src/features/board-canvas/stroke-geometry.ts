import type { Sample } from "./types";
export function simplifyStroke(points: Sample[], tolerance = 0.5): Sample[] {
  if (points.length < 3) return points.slice();
  const keep = new Set([0, points.length - 1]);
  for (let i = 1; i < points.length - 1; i++)
    if (
      (points[i][2] - points[i - 1][2]) * (points[i + 1][2] - points[i][2]) <
      0
    )
      keep.add(i);
  const stack: [[number, number]] | [number, number][] = [
    [0, points.length - 1],
  ];
  while (stack.length) {
    const [a, b] = stack.pop()!,
      p = points[a],
      q = points[b],
      dx = q[0] - p[0],
      dy = q[1] - p[1],
      length = dx * dx + dy * dy;
    let far = tolerance * tolerance,
      index = -1;
    for (let i = a + 1; i < b; i++) {
      const v = points[i],
        u = length
          ? Math.max(
              0,
              Math.min(1, ((v[0] - p[0]) * dx + (v[1] - p[1]) * dy) / length),
            )
          : 0,
        d = (v[0] - p[0] - u * dx) ** 2 + (v[1] - p[1] - u * dy) ** 2;
      if (d > far) {
        far = d;
        index = i;
      }
    }
    if (index !== -1) {
      keep.add(index);
      stack.push([a, index], [index, b]);
    }
  }
  return [...keep].sort((a, b) => a - b).map((i) => points[i]);
}
export function strokePath(
  g: {
    frame: { x?: number; y?: number; w: number; h: number; z?: number };
    samples: Sample[];
    renderVersion?: 1;
  },
  width: number,
): string {
  const p = g.samples.map(([x, y, pressure]) => [
    x * g.frame.w,
    y * g.frame.h,
    (width * (0.25 + pressure * 0.75)) / 2,
  ]);
  if (!p.length) return "";
  if (p.length === 1) {
    const [x, y, r] = p[0];
    return `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;
  }
  const left: number[][] = [],
    right: number[][] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[Math.max(0, i - 1)],
      b = p[Math.min(p.length - 1, i + 1)],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      d = Math.hypot(dx, dy) || 1,
      [x, y, r] = p[i];
    left.push([x - (dy / d) * r, y + (dx / d) * r]);
    right.push([x + (dy / d) * r, y - (dx / d) * r]);
  }
  return `M${[...left, ...right.reverse()].map((a) => a.join(",")).join("L")}Z`;
}
