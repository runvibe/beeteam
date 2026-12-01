import { useEffect, useState } from "react";
import type { BoardObjectsApi } from "@/api/board-objects";
import { binaryDraftStore } from "./binary-draft-store";
import { t } from "@/i18n";
import { acquireThumbnail } from "./image-loader";
export function ImageItem({
  assetId,
  draftId,
  alt,
  api,
}: {
  assetId: string;
  draftId?: string;
  alt: string;
  api: BoardObjectsApi;
}) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let local = "";
    setUrl("");
    setFailed(false);
    const request = assetId ? acquireThumbnail(api, assetId) : null;
    void (async () => {
      if (abort.signal.aborted) return;
      const blob = assetId
        ? await request!.promise
        : draftId
          ? await binaryDraftStore.get(draftId)
          : null;
      if (blob && !abort.signal.aborted) {
        local = URL.createObjectURL(blob);
        setUrl(local);
      }
    })().catch(() => {
      if (!abort.signal.aborted) setFailed(true);
    });
    return () => {
      abort.abort();
      request?.release();
      if (local) URL.revokeObjectURL(local);
    };
  }, [assetId, draftId, api]);
  return url ? (
    <img src={url} alt={alt} draggable={false} />
  ) : (
    <span>{t(failed ? "canvas.imageError" : "canvas.imageLoading")}</span>
  );
}
