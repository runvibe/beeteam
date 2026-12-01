import type { BoardCard } from "@/api/notes";
import { entity } from "../board-grid/data";
import type { TextSummary } from "../board-text/types";
import {
  anchorPoint,
  type TargetRegistry,
  type TargetState,
} from "./connector-resolution";
import type { Endpoint, Frame, ObjectSummary, Point, TargetRef } from "./types";
export type RegistryEntry = {
  target: TargetRef;
  label: string;
  frame: Frame;
  state: TargetState["state"];
};
export function objectRegistry(
  cards: Map<string, BoardCard>,
  frames: Record<string, Frame>,
  visible: string[],
  texts: TextSummary[],
  objects: ObjectSummary[],
  complete: boolean,
): TargetRegistry & { entries: RegistryEntry[]; maxZ: number } {
  const shown = new Set(visible),
    entries: RegistryEntry[] = [],
    aliases: RegistryEntry[] = [];
  for (const [id, card] of cards)
    if (frames[id])
      entries.push({
        target: { kind: card.kind, id },
        label: entity(card).title,
        frame: frames[id],
        state: shown.has(id) ? "visible" : "filtered",
      });
  for (const text of texts) {
    if (text.convertedNoteId) {
      const note = entries.find((e) => e.target.id === text.convertedNoteId);
      if (note)
        aliases.push({ ...note, target: { kind: "text", id: text.id } });
    } else if (!text.deletedAt)
      entries.push({
        target: { kind: "text", id: text.id },
        label: text.preview,
        frame: text.frame,
        state: "visible",
      });
  }
  for (const obj of objects)
    if ((obj.kind === "shape" || obj.kind === "image") && !obj.deletedAt)
      entries.push({
        target: { kind: obj.kind, id: obj.id },
        label: obj.kind === "image" ? obj.geometry.alt : obj.geometry.shape,
        frame: obj.geometry.frame,
        state: "visible",
      });
  const map = new Map(
    [...entries, ...aliases].map((e) => [`${e.target.kind}:${e.target.id}`, e]),
  );
  return {
    entries,
    maxZ: Math.max(
      0,
      ...Object.values(frames).map((f) => f.z),
      ...texts.map((t) => t.frame?.z ?? 0),
      ...objects.map((o) =>
        "frame" in o.geometry ? o.geometry.frame.z : o.geometry.z,
      ),
    ),
    resolve: (target) =>
      map.get(`${target.kind}:${target.id}`) ?? {
        state: complete ? "unavailable" : "loading",
      },
  };
}
export function pickBinding(
  point: Point,
  registry: { entries: RegistryEntry[] },
  scale: number,
  exclude?: TargetRef,
): Endpoint | null {
  let best: Endpoint | null = null,
    distance = 12 / scale;
  for (const entry of registry.entries) {
    if (
      entry.state !== "visible" ||
      (entry.target.id === exclude?.id && entry.target.kind === exclude.kind)
    )
      continue;
    for (const side of ["top", "right", "bottom", "left"] as const) {
      const p = anchorPoint(entry.frame, side, 0.5),
        d = Math.hypot(p.x - point.x, p.y - point.y);
      if (d <= distance) {
        distance = d;
        best = {
          kind: "bound",
          target: entry.target,
          anchor: { side, offset: 0.5 },
          fallback: p,
        };
      }
    }
  }
  return best;
}
