/** A deterministic exclusive lock manager for jsdom. */
export function testDraftLocks() {
  const active = new Map<string, Promise<void>>();
  return {
    async request<T>(
      name: string,
      options: LockOptions,
      use: LockGrantedCallback<T>,
    ) {
      const previous = active.get(name);
      if (previous && options.ifAvailable) return await use(null);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const barrier = previous ? previous.then(() => gate) : gate;
      active.set(name, barrier);
      try {
        await previous;
        if (options.signal?.aborted) throw options.signal.reason;
        return await use({ name, mode: "exclusive" });
      } finally {
        release();
        if (active.get(name) === barrier) active.delete(name);
      }
    },
  };
}
