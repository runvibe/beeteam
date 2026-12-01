export type CanvasCommand = {
  id: string;
  resourceKey: string;
  order: number;
  bytes: () => number;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  dispose?: () => void;
};
export class CanvasHistory {
  undoStack: CanvasCommand[] = [];
  redoStack: CanvasCommand[] = [];
  busy = false;
  error?: unknown;
  pending?: CanvasCommand;
  pendingRedo?: boolean;
  private preflight: () => Promise<void>;
  constructor(preflight: () => Promise<void>) {
    this.preflight = preflight;
  }
  record(command: CanvasCommand) {
    if (this.pending) return;
    const index = this.undoStack.findIndex((c) => c.id === command.id);
    if (index >= 0) this.undoStack[index] = command;
    else this.undoStack.push(command);
    this.undoStack.sort((a, b) => a.order - b.order);
    this.redoStack.forEach((c) => c.dispose?.());
    this.redoStack = [];
    while (
      this.undoStack.length > 100 ||
      this.undoStack.reduce((n, c) => n + c.bytes(), 0) > 8 * 1024 * 1024
    )
      this.undoStack.shift()?.dispose?.();
  }
  invalidate(key: string) {
    if (this.pending?.resourceKey === key) {
      this.pending = undefined;
      this.pendingRedo = undefined;
    }
    for (const name of ["undoStack", "redoStack"] as const) {
      this[name]
        .filter((c) => c.resourceKey === key)
        .forEach((c) => c.dispose?.());
      this[name] = this[name].filter((c) => c.resourceKey !== key);
    }
  }
  async travel(redo = false) {
    if (this.busy) return;
    this.busy = true;
    this.error = undefined;
    try {
      if (this.pending && this.pendingRedo !== redo)
        throw Error("history_direction_pending");
      const retry = this.pending;
      await this.preflight();
      if (retry && this.pending !== retry) return;
      const from = redo ? this.redoStack : this.undoStack,
        to = redo ? this.undoStack : this.redoStack;
      const command = from.at(-1);
      if (!command) return;
      this.pending = command;
      this.pendingRedo = redo;
      await (redo ? command.redo() : command.undo());
      this.pending = undefined;
      this.pendingRedo = undefined;
      const index = from.indexOf(command);
      if (index >= 0) {
        from.splice(index, 1);
        to.push(command);
      }
    } catch (e) {
      this.error = e;
    } finally {
      this.busy = false;
    }
  }
}
