import { runtimeConfig } from "@/runtime";
import {
  apply,
  validate,
  type Operation,
  type Preferences,
} from "@/features/board-grid/order";

export function browserPreferenceScope() {
  return new URL(runtimeConfig.apiBaseUrl, location.origin).href.replace(
    /\/$/,
    "",
  );
}
export function preferenceStore(
  boardId: string,
  scope = browserPreferenceScope(),
) {
  const nativeScope = window.__BEE_LOCAL_DRAFT_SCOPE__;
  async function browser(op?: Operation): Promise<Preferences> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("beeteam-board-layouts", 1);
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        reject(new Error("layout_storage_blocked"));
      };
      request.onupgradeneeded = () =>
        request.result.createObjectStore("layouts");
      request.onsuccess = () =>
        blocked ? request.result.close() : resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<Preferences>((resolve, reject) => {
        const tx = db.transaction("layouts", op ? "readwrite" : "readonly");
        const store = tx.objectStore("layouts"),
          key = [scope, boardId];
        const read = store.get(key);
        let result: Preferences;
        read.onsuccess = () => {
          try {
            const previous = validate(read.result);
            result = op ? apply(previous, op) : previous;
            if (result !== previous) store.put(result, key);
          } catch (error) {
            tx.abort();
            reject(error);
          }
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () =>
          reject(tx.error ?? new Error("layout_transaction_aborted"));
      });
    } finally {
      db.close();
    }
  }
  async function execute(op?: Operation): Promise<Preferences> {
    if (!nativeScope) return browser(op);
    if (window.__BEE_LOCAL_DRAFT_SCOPE__ !== nativeScope)
      throw new Error("layout_profile_changed");
    const { invoke } = await import("@tauri-apps/api/core");
    const send = (request: object) => {
      if (window.__BEE_LOCAL_DRAFT_SCOPE__ !== nativeScope)
        throw new Error("layout_profile_changed");
      return invoke<{ applied: boolean; value: unknown }>("board_preferences", {
        request: { ...request, boardId },
      });
    };
    let reply = await send({ operation: "load" });
    while (op) {
      const current = validate(reply.value),
        next = apply(current, op);
      if (next === current) return current;
      reply = await send({
        operation: "compareAndSet",
        revision: current.revision,
        value: next,
      });
      if (reply.applied) break;
    }
    return validate(reply.value);
  }
  return { execute };
}
