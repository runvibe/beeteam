import { useEffect, useState } from "react";
import type { BoardObjectsApi } from "@/api/board-objects";
import { binaryDraftStore } from "./binary-draft-store";
import { t } from "@/i18n";
let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(run: () => Promise<T>) {
  if (active >= 8) await new Promise<void>((r) => waiting.push(r));
  else active++;
  try {
    return await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}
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
    void slot(async () => {
      if (abort.signal.aborted) return;
      const blob = assetId
        ? await api.thumbnail(assetId, abort.signal)
        : draftId
          ? await binaryDraftStore.get(draftId)
          : null;
      if (blob && !abort.signal.aborted) {
        local = URL.createObjectURL(blob);
        setUrl(local);
      }
    }).catch(() => {
      if (!abort.signal.aborted) setFailed(true);
    });
    return () => {
      abort.abort();
      if (local) URL.revokeObjectURL(local);
    };
  }, [assetId, draftId, api]);
  return url ? (
    <img src={url} alt={alt} draggable={false} />
  ) : (
    <span>{t(failed ? "canvas.imageError" : "canvas.imageLoading")}</span>
  );
}
