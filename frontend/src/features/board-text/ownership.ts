export type TextOwnership = "checking" | "owner" | "other" | "unavailable";
/** A session owns the board's recovery files until its tab closes, including navigation. */
export class BoardTextLease {
  status: TextOwnership = "checking";
  private listeners = new Set<() => void>();
  private started = false;
  private closed = false;
  private release?: () => void;
  private abort = new AbortController();
  private key: string;
  private locks?: LockManager;
  private native: boolean;
  constructor(
    key: string,
    locks: LockManager | undefined = navigator.locks,
    native = !!window.__BEE_LOCAL_DRAFT_SCOPE__,
  ) {
    this.key = key;
    this.locks = locks;
    this.native = native;
  }
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private show(status: TextOwnership) {
    if (this.closed) return;
    this.status = status;
    this.listeners.forEach((fn) => fn());
  }
  acquire() {
    if (this.started || this.closed) return;
    this.started = true;
    if (this.native) {
      this.show("owner");
      return;
    }
    if (!this.locks) {
      this.show("unavailable");
      return;
    }
    const hold = async (lock: Lock | null) => {
      if (!lock || this.closed) return;
      const gate = new Promise<void>((resolve) => {
        this.release = resolve;
      });
      this.show("owner");
      await gate;
    };
    void this.locks
      .request(this.key, { ifAvailable: true }, async (lock) => {
        if (lock) return hold(lock);
        this.show("other");
        await this.locks!.request(
          this.key,
          { signal: this.abort.signal },
          hold,
        );
      })
      .catch(() => this.show("unavailable"));
  }
  close() {
    this.closed = true;
    this.abort.abort();
    this.release?.();
    this.status = "unavailable";
  }
}
