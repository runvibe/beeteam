import { createTransport, type HttpOptions } from "./http-transport";
import { createWorkerTransport } from "./worker-transport";
import { binaryDraftStore } from "@/features/board-canvas/binary-draft-store";
import type {
  BoardObject,
  ObjectSummary,
  ObjectWrite,
} from "@/features/board-canvas/types";
export function createBoardObjectsApi(options: HttpOptions = {}) {
  const baseUrl = (options.baseUrl ?? "/api/v2")
    .replace(/\/$/, "")
    .replace(/\/v1$/, "/v2");
  const request = options.expectedAppVersion
    ? createWorkerTransport({ ...options, baseUrl }).request
    : createTransport({ ...options, baseUrl });
  return {
    get: (id: string) =>
      request<BoardObject>(`/board-objects/${encodeURIComponent(id)}`),
    list: (board: string, offset = 0, signal?: AbortSignal) =>
      request<{
        items: ObjectSummary[];
        hasMore: boolean;
        nextOffset: number | null;
      }>(
        `/boards/${encodeURIComponent(board)}/objects?state=all&limit=500&offset=${offset}`,
        { signal },
      ),
    thumbnail: (id: string, signal?: AbortSignal) =>
      request<Blob>(
        `/board-assets/${encodeURIComponent(id)}/thumbnail`,
        { signal },
        true,
      ),
    write: async (p: ObjectWrite): Promise<BoardObject> => {
      const headers = {
        "Idempotency-Key": p.key,
        ...(p.version === undefined ? {} : { "If-Match": `"${p.version}"` }),
      };
      if (p.operation === "image") {
        if (!p.blobRef) throw Error("missing_image_draft");
        const blob = await binaryDraftStore.get(p.blobRef.id);
        if (!blob) throw Error("missing_image_bytes");
        const body = new FormData();
        for (const [key, value] of Object.entries(p.body))
          body.append(
            key,
            typeof value === "string" ? value : JSON.stringify(value),
          );
        body.append(
          "file",
          new Blob([blob], { type: p.blobRef.type }),
          p.blobRef.name,
        );
        const result = await request<{ object: BoardObject }>(
          `/boards/${encodeURIComponent(p.boardId)}/object-images`,
          { method: "POST", headers, body },
        );
        return result.object;
      }
      const path =
        p.operation === "create"
          ? `/boards/${encodeURIComponent(p.boardId)}/objects`
          : `/board-objects/${encodeURIComponent(p.objectId!)}${p.operation === "restore" ? "/restore" : ""}`;
      return request<BoardObject>(path, {
        method:
          p.operation === "update"
            ? "PATCH"
            : p.operation === "delete"
              ? "DELETE"
              : "POST",
        headers,
        body: JSON.stringify(p.body),
      });
    },
  };
}
export type BoardObjectsApi = ReturnType<typeof createBoardObjectsApi>;
