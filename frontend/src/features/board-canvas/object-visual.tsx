import { memo, useMemo } from "react";
import type { BoardObjectsApi } from "@/api/board-objects";
import { ImageItem } from "./image-item";
import { strokePath } from "./stroke-geometry";
import { resolveConnector, type TargetRegistry } from "./connector-resolution";
import type { ObjectBuffer } from "./types";
export const colors: Record<string, string> = {
  default: "var(--foreground, currentColor)",
  muted: "var(--muted-foreground, #888)",
  accent: "var(--primary, #a87836)",
  red: "#d85757",
  amber: "#bd8b22",
  green: "#47966c",
  blue: "#588fc9",
};
export function objectBounds(b: ObjectBuffer, registry: TargetRegistry) {
  return "frame" in b.geometry
    ? b.geometry.frame
    : resolveConnector(
        b as Extract<ObjectBuffer, { kind: "arrow" | "connector" }>,
        registry,
      ).frame;
}
function ObjectVisualView({
  buffer: b,
  registry,
  api,
  id,
  scale = 1,
}: {
  buffer: ObjectBuffer;
  registry: TargetRegistry;
  api: BoardObjectsApi;
  id: string;
  scale?: number;
}) {
  const stroke = useMemo(
    () => (b.kind === "stroke" ? strokePath(b.geometry, b.style.width) : ""),
    [b],
  );
  const f = objectBounds(b, registry),
    s = b.style,
    color = colors[s.color],
    fill = s.fill === "none" ? "none" : colors[s.fill];
  if (b.kind === "image")
    return (
      <ImageItem
        api={api}
        assetId={b.geometry.assetId}
        draftId={id}
        alt={b.geometry.alt}
      />
    );
  const line =
    b.kind === "arrow" || b.kind === "connector"
      ? resolveConnector(b, registry)
      : null;
  return (
    <svg
      width={f.w}
      height={f.h}
      style={{ overflow: "visible", opacity: s.opacity }}
      aria-hidden
    >
      <defs>
        <marker
          id={`arrow-${id}`}
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto-start-reverse"
          markerUnits="strokeWidth"
        >
          <path d="M0,0 L8,4 L0,8 Z" fill={color} />
        </marker>
      </defs>
      <g
        fill={fill}
        stroke={color}
        strokeWidth={s.width}
        strokeDasharray={
          s.dash === "dashed" ? `${s.width * 4} ${s.width * 3}` : undefined
        }
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {b.kind === "stroke" && <path d={stroke} fill={color} stroke="none" />}
        {b.kind === "shape" &&
          (b.geometry.shape === "ellipse" ? (
            <ellipse cx={f.w / 2} cy={f.h / 2} rx={f.w / 2} ry={f.h / 2} />
          ) : b.geometry.shape === "diamond" ? (
            <polygon
              points={`${f.w / 2},0 ${f.w},${f.h / 2} ${f.w / 2},${f.h} 0,${f.h / 2}`}
            />
          ) : (
            <rect width={f.w} height={f.h} rx="4" />
          ))}
        {line && (
          <>
            <polyline
              fill="none"
              points={line.points
                .map((p) => `${p.x - f.x},${p.y - f.y}`)
                .join(" ")}
              markerStart={
                s.start === "arrow" ? `url(#arrow-${id})` : undefined
              }
              markerEnd={s.end === "arrow" ? `url(#arrow-${id})` : undefined}
            />
            <polyline
              fill="none"
              stroke="transparent"
              strokeWidth={Math.max(s.width, 16 / scale)}
              points={line.points
                .map((p) => `${p.x - f.x},${p.y - f.y}`)
                .join(" ")}
            />
            {[line.start, line.end].map((end, i) =>
              end.state === "unavailable" ? (
                <circle
                  key={i}
                  cx={end.point.x - f.x}
                  cy={end.point.y - f.y}
                  r={5 / scale}
                  fill="none"
                  strokeDasharray="2 2"
                />
              ) : null,
            )}
          </>
        )}
      </g>
    </svg>
  );
}

export const ObjectVisual = memo(
  ObjectVisualView,
  (a, b) =>
    a.buffer === b.buffer &&
    a.api === b.api &&
    a.id === b.id &&
    ((a.buffer.kind !== "arrow" && a.buffer.kind !== "connector") ||
      (a.registry === b.registry && a.scale === b.scale)),
);
