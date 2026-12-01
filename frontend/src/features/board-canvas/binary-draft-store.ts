import { runtimeConfig } from "@/runtime";
const chunk = 256 * 1024,
  quota = 100 * 1024 * 1024;
export function canvasScope() {
  return (
    window.__BEE_LOCAL_DRAFT_SCOPE__ ??
    new URL(runtimeConfig.apiBaseUrl, location.origin).href
  );
}
export async function blobHash(blob: Blob) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
    ),
  ]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
type Entry = { blob: Blob; hash: string; size: number };
async function native(request: object): Promise<any> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke("local_draft_blobs", { request });
}
let opening: Promise<IDBDatabase> | undefined;
function open() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("beeteam-board-image-drafts-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("blobs");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = undefined;
      reject(request.error);
    };
  }));
}
export const binaryDraftStore = {
  async put(id: string, blob: Blob) {
    if (blob.size <= 0 || blob.size > 10 * 1024 * 1024)
      throw Error("image_size_limit");
    const hash = await blobHash(blob);
    if (window.__BEE_LOCAL_DRAFT_SCOPE__) {
      await native({ operation: "begin", id, size: blob.size, hash });
      for (let offset = 0; offset < blob.size; offset += chunk)
        await native({
          operation: "append",
          id,
          offset,
          bytes: [
            ...new Uint8Array(
              await blob.slice(offset, offset + chunk).arrayBuffer(),
            ),
          ],
        });
      await native({ operation: "commit", id });
    } else {
      const db = await open(),
        prefix = canvasScope() + "\0",
        key = prefix + id;
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("blobs", "readwrite"),
          store = tx.objectStore("blobs");
        let failure: unknown;
        let total = blob.size;
        const cursor = store.openCursor(
          IDBKeyRange.bound(prefix, prefix + "\uffff"),
        );
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (c) {
            if (c.key === key) {
              if (c.value.hash !== hash) {
                failure = Error("blob_identity_conflict");
                tx.abort();
                return;
              }
            } else total += c.value.size;
            c.continue();
          } else if (total > quota) {
            failure = Error("blob_quota");
            tx.abort();
          } else store.put({ blob, hash, size: blob.size }, key);
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(failure ?? tx.error);
        tx.onabort = () =>
          reject(failure ?? tx.error ?? Error("blob_write_aborted"));
      });
    }
    return { hash, size: blob.size };
  },
  async get(id: string): Promise<Blob | null> {
    let entry: Entry | undefined;
    if (window.__BEE_LOCAL_DRAFT_SCOPE__) {
      const first = await native({ operation: "read", id, offset: 0 });
      if (!first) return null;
      const parts: Uint8Array<ArrayBuffer>[] = [new Uint8Array(first.bytes)];
      for (let offset = chunk; offset < first.size; offset += chunk) {
        const part = await native({ operation: "read", id, offset });
        if (!part || part.hash !== first.hash || part.size !== first.size)
          throw Error("blob_read_changed");
        parts.push(new Uint8Array(part.bytes));
      }
      entry = { blob: new Blob(parts), size: first.size, hash: first.hash };
    } else {
      const db = await open();
      entry = await new Promise<Entry | undefined>((resolve, reject) => {
        const tx = db.transaction("blobs", "readonly"),
          r = tx.objectStore("blobs").get(canvasScope() + "\0" + id);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    if (!entry) return null;
    if (
      entry.blob.size !== entry.size ||
      (await blobHash(entry.blob)) !== entry.hash
    )
      throw Error("blob_hash_mismatch");
    return entry.blob;
  },
  async remove(id: string) {
    if (window.__BEE_LOCAL_DRAFT_SCOPE__) {
      await native({ operation: "remove", id });
      return;
    }
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("blobs", "readwrite");
      tx.objectStore("blobs").delete(canvasScope() + "\0" + id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
};
