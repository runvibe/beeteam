import { simplifyStroke } from "./stroke-geometry";
import {
  defaultObjectStyle,
  type ObjectBuffer,
  type ObjectStyle,
  type Point,
  type Sample,
} from "./types";
export type CanvasTool =
  "select" | "pan" | "text" | "pen" | "shape" | "arrow" | "connector" | "image";
export const snap = (n: number) =>
  Math.max(-999996, Math.min(999996, Math.round(n / 12) * 12));
export class CanvasToolController {
  limited = false;
  samples: Sample[] = [];
  private pointer = -1;
  private tool: CanvasTool = "select";
  private origin: Point = { x: 0, y: 0 };
  private screen: Point = { x: 0, y: 0 };
  private last: Point = { x: 0, y: 0 };
  private style = defaultObjectStyle;
  private z = 0;
  private distance = 0;
  begin(
    tool: CanvasTool,
    id: number,
    world: Point,
    screen: Point,
    style: ObjectStyle,
    z: number,
    pressure: number,
  ) {
    this.pointer = id;
    this.tool = tool;
    this.origin = world;
    this.last = world;
    this.screen = screen;
    this.style = structuredClone(style);
    this.z = z;
    this.samples = [[world.x, world.y, pressure]];
    this.distance = 0;
    this.limited = false;
  }
  resume(buffer: Extract<ObjectBuffer, { kind: "stroke" }>) {
    const { frame, samples } = buffer.geometry;
    this.samples = samples.map(([x, y, p]) => [
      frame.x + x * frame.w,
      frame.y + y * frame.h,
      p,
    ]);
    this.origin = { x: this.samples[0][0], y: this.samples[0][1] };
    this.style = buffer.style;
    this.z = frame.z;
  }
  move(id: number, world: Point, screen: Point, pressure: number) {
    if (id !== this.pointer || this.limited) return;
    this.last = {
      x: Math.max(
        this.origin.x - 9588,
        Math.min(
          this.origin.x + 9588,
          Math.max(-999996, Math.min(999996, world.x)),
        ),
      ),
      y: Math.max(
        this.origin.y - 9588,
        Math.min(
          this.origin.y + 9588,
          Math.max(-999996, Math.min(999996, world.y)),
        ),
      ),
    };
    this.distance = Math.hypot(
      screen.x - this.screen.x,
      screen.y - this.screen.y,
    );
    if (this.tool === "pen") {
      const xs = this.samples.map((p) => p[0]),
        ys = this.samples.map((p) => p[1]);
      if (
        this.samples.length >= 8192 ||
        Math.max(...xs, this.last.x) - Math.min(...xs, this.last.x) > 9588 ||
        Math.max(...ys, this.last.y) - Math.min(...ys, this.last.y) > 9588
      ) {
        this.limited = true;
        return;
      }
    }
    const last = this.samples.at(-1);
    if (
      !last ||
      last[0] !== this.last.x ||
      last[1] !== this.last.y ||
      last[2] !== pressure
    )
      this.samples.push([this.last.x, this.last.y, pressure]);
  }
  preview(): ObjectBuffer | null {
    const a = this.origin,
      b = this.last,
      frame = {
        x: snap(Math.min(a.x, b.x)),
        y: snap(Math.min(a.y, b.y)),
        w: Math.max(12, Math.min(9600, snap(Math.abs(b.x - a.x)))),
        h: Math.max(12, Math.min(9600, snap(Math.abs(b.y - a.y)))),
        z: this.z,
      };
    if (this.tool === "pen") {
      const points = simplifyStroke(this.samples),
        xs = points.map((p) => p[0]),
        ys = points.map((p) => p[1]);
      frame.x = Math.floor(Math.min(...xs) / 12) * 12;
      frame.y = Math.floor(Math.min(...ys) / 12) * 12;
      frame.w = Math.max(12, Math.ceil((Math.max(...xs) - frame.x) / 12) * 12);
      frame.h = Math.max(12, Math.ceil((Math.max(...ys) - frame.y) / 12) * 12);
      return {
        kind: "stroke",
        geometry: {
          frame,
          samples: points.map(([x, y, p]) => [
            (x - frame.x) / frame.w,
            (y - frame.y) / frame.h,
            p,
          ]),
          renderVersion: 1,
        },
        style: this.style,
      };
    }
    if (this.tool === "shape")
      return {
        kind: "shape",
        geometry: { frame, shape: "rectangle" },
        style: this.style,
      };
    if (this.tool === "arrow" || this.tool === "connector")
      return {
        kind: this.tool,
        geometry: {
          start: { kind: "free", point: { x: snap(a.x), y: snap(a.y) } },
          end: { kind: "free", point: { x: snap(b.x), y: snap(b.y) } },
          route: "straight",
          z: this.z,
        },
        style: { ...this.style, end: "arrow" },
      };
    return null;
  }
  finish(id: number) {
    if (id !== this.pointer) return null;
    const result =
      this.tool !== "pen" && this.distance < 6 ? null : this.preview();
    this.cancel();
    return result;
  }
  cancel() {
    this.pointer = -1;
    this.samples = [];
  }
}
