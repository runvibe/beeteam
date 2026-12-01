import type { BoardObjectsApi } from "@/api/board-objects";
type Entry = {
  promise: Promise<Blob>;
  abort: AbortController;
  users: number;
  timer?: ReturnType<typeof setTimeout>;
};
const caches = new WeakMap<BoardObjectsApi, Map<string, Entry>>();
let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(run: () => Promise<T>) {
  if (active >= 8) await new Promise<void>((resolve) => waiting.push(resolve));
  else active++;
  try {
    return await run();
  } finally {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}
export function acquireThumbnail(api: BoardObjectsApi, id: string) {
  let cache = caches.get(api);
  if (!cache) {
    cache = new Map();
    caches.set(api, cache);
  }
  let entry = cache.get(id);
  if (!entry) {
    const abort = new AbortController();
    entry = {
      users: 0,
      abort,
      promise: slot(() => {
        abort.signal.throwIfAborted();
        return api.thumbnail(id, abort.signal);
      }),
    };
    cache.set(id, entry);
  }
  const current = entry;
  clearTimeout(current.timer);
  current.users++;
  return {
    promise: current.promise,
    release: () => {
      if (--current.users === 0)
        current.timer = setTimeout(() => {
          if (!current.users) {
            current.abort.abort();
            if (cache!.get(id) === current) cache!.delete(id);
          }
        }, 0);
    },
  };
}
