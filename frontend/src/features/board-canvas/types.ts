import type { FreeCard } from "../board-grid/free-geometry";
export type Point = { x: number; y: number };
export type TargetRef = {
  kind: "task" | "note" | "text" | "shape" | "image";
  id: string;
};
export type Endpoint =
  | { kind: "free"; point: Point }
  | {
      kind: "bound";
      target: TargetRef;
      anchor: { side: "top" | "right" | "bottom" | "left"; offset: number };
      fallback: Point;
    };
export type Frame = FreeCard;
export type Sample = [number, number, number];
export type ObjectStyle = {
  color: string;
  width: number;
  fill: string;
  opacity: number;
  dash: "solid" | "dashed";
  start: "none" | "arrow";
  end: "none" | "arrow";
};
export const defaultObjectStyle: ObjectStyle = {
  color: "default",
  width: 2,
  fill: "none",
  opacity: 1,
  dash: "solid",
  start: "none",
  end: "none",
};
export type ObjectBuffer =
  | {
      kind: "stroke";
      geometry: { frame: Frame; samples: Sample[]; renderVersion: 1 };
      style: ObjectStyle;
    }
  | {
      kind: "shape";
      geometry: { frame: Frame; shape: "rectangle" | "ellipse" | "diamond" };
      style: ObjectStyle;
    }
  | {
      kind: "arrow" | "connector";
      geometry: {
        start: Endpoint;
        end: Endpoint;
        route: "straight" | "elbow";
        z: number;
      };
      style: ObjectStyle;
    }
  | {
      kind: "image";
      geometry: {
        frame: Frame;
        assetId: string;
        alt: string;
        lockAspect: boolean;
      };
      style: ObjectStyle;
    };
export type Asset = {
  id: string;
  boardId: string;
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
  mediaType: string;
  contentPath: string;
  thumbnailPath: string;
};
export type BoardObject = ObjectBuffer & {
  id: string;
  boardId: string;
  version: number;
  deletedAt: string | null;
  asset?: Asset;
};
export type ObjectSummary = BoardObject & { previewTruncated: boolean };
export type BlobRef = {
  id: string;
  hash: string;
  size: number;
  name: string;
  type: string;
};
export type ObjectWrite = {
  operation: "create" | "update" | "delete" | "restore" | "image";
  key: string;
  boardId: string;
  objectId?: string;
  version?: number;
  body: object;
  revision: number;
  blobRef?: BlobRef;
  history?: boolean;
  order?: number;
};
export type ObjectDraft = {
  format: "board-object";
  boardId: string;
  buffer: ObjectBuffer;
  base?: BoardObject;
  pending?: ObjectWrite;
  revision: number;
  dirty: boolean;
  incomplete?: boolean;
  blobRef?: BlobRef;
};
export function bufferOf(row: BoardObject | ObjectBuffer): ObjectBuffer {
  return structuredClone({
    kind: row.kind,
    geometry: row.geometry,
    style: row.style,
  }) as ObjectBuffer;
}
export const objectZ = (b: ObjectBuffer) =>
  "frame" in b.geometry ? b.geometry.frame.z : b.geometry.z;
