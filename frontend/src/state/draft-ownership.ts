import { useEffect, useRef, useState } from "react";
import { runtimeConfig } from "@/runtime";
import type { DraftKind } from "./local-drafts";

export type DraftOwnership = "checking" | "owner" | "other" | "unavailable";

/** Keep a draft writable in one tab for the lifetime of its editor. */
export function useDraftOwnership(
  kind: DraftKind,
  draftId: string,
  beforeRelease?: () => Promise<void>,
) {
  const scope = new URL(runtimeConfig.apiBaseUrl, location.origin).href.replace(
    /\/$/,
    "",
  );
  const key = JSON.stringify([
    "beeteam-draft",
    scope,
    kind,
    draftId.toLowerCase(),
  ]);
  const settle = useRef(beforeRelease);
  settle.current = beforeRelease;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    attempt: number;
    status: DraftOwnership;
  }>();

  useEffect(() => {
    let live = true;
    let unlock: (() => void) | undefined;
    const abort = new AbortController();
    const show = (status: DraftOwnership) => {
      if (live) setResult({ key, attempt, status });
    };
    const hold = async (lock: Lock | null) => {
      if (!live || !lock) return;
      const release = new Promise<void>((resolve) => {
        unlock = resolve;
      });
      show("owner");
      await release;
    };
    if (window.__BEE_LOCAL_DRAFT_SCOPE__) {
      // The desktop bridge accepts calls only from the main window.
      show("owner");
    } else if (!navigator.locks) {
      show("unavailable");
    } else {
      // Probe for a visible contention status, then wait fairly for takeover.
      // Abort a queued acquisition when the editor closes or retries.
      void navigator.locks
        .request(key, { ifAvailable: true }, async (lock) => {
          if (!live) return;
          if (lock) return hold(lock);
          show("other");
          await navigator.locks.request(key, { signal: abort.signal }, hold);
        })
        .catch(() => show("unavailable"));
    }
    return () => {
      live = false;
      abort.abort();
      if (!unlock) return;
      const flush = settle.current;
      void Promise.resolve()
        .then(flush)
        .catch(() => {})
        .finally(unlock);
    };
  }, [key, attempt]);

  const status =
    result?.key === key && result.attempt === attempt
      ? result.status
      : "checking";
  return {
    status,
    retry: () => setAttempt((previous) => previous + 1),
  };
}
