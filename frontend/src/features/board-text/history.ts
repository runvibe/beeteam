import {nextCanvasOrder} from "../board-canvas/history-sequence";
import type { TextBuffer, Conversion, TextWrite } from "./types";
import type { TextController } from "./save-controller";
type Step = { operation: TextWrite["operation"]; body: object };
export type TextCommand = {
  controller: TextController;
  before: TextBuffer | null;
  after: TextBuffer | null;
  kind: "typing" | "change" | "conversion";
  time: number;
  order?: number;
  conversion?: Conversion;
  selectionBefore?: [number, number];
  selectionAfter?: [number, number];
  travel?: { redo: boolean; steps: Step[]; index: number; pendingKey?: string };
};
export class TextHistory {
  undoStack: TextCommand[] = [];
  redoStack: TextCommand[] = [];
  busy = false;
  blocked = false;
  managed = false;
  onRecord?: (command:TextCommand)=>void;
  onInvalidate?: (controller:TextController)=>void;
  error?: unknown;
  private boundary = true;
  close() {
    this.boundary = true;
  }
  invalidate(c: TextController) {
    this.undoStack = this.undoStack.filter((cmd) => cmd.controller !== c);
    this.redoStack = this.redoStack.filter((cmd) => cmd.controller !== c);
    this.close();
    this.onInvalidate?.(c);
  }
  record(command: TextCommand, confirmed = false) {
    if ((this.busy || this.blocked) && !confirmed) return false;
    command.order ??= nextCanvasOrder();
    const previous = this.undoStack.at(-1);
    if (
      !this.boundary &&
      command.kind === "typing" &&
      previous?.kind === "typing" &&
      previous.controller === command.controller &&
      command.time - previous.time < 1000
    ) {
      previous.after = command.after;
      previous.selectionAfter = command.selectionAfter;
      previous.time = command.time;
    } else this.undoStack.push(command);
    this.boundary = command.kind !== "typing";
    this.redoStack = [];
    this.undoStack.sort((a,b)=>(a.order??0)-(b.order??0));
    this.onRecord?.(this.undoStack.includes(command)?command:previous!);
    while (!this.managed && (this.undoStack.length > 100 || this.bytes() > 8 * 1024 * 1024))
      this.undoStack.shift();
    return true;
  }
  private bytes() {
    return new TextEncoder().encode(
      JSON.stringify(
        [...this.undoStack, ...this.redoStack].map(
          ({ controller: _, ...data }) => data,
        ),
      ),
    ).length;
  }
  private steps(cmd: TextCommand, redo: boolean): Step[] {
    if (cmd.kind === "conversion")
      return [
        {
          operation: redo ? "conversion/redo" : "conversion/undo",
          body: {
            conversionId: cmd.conversion!.conversionId,
            expectedNoteVersion: cmd.conversion!.note.version,
          },
        },
      ];
    const value = redo ? cmd.after : cmd.before;
    if (value === null) return [{ operation: "delete", body: {} }];
    return [
      ...(cmd.controller.snapshot().base?.deletedAt
        ? [{ operation: "restore" as const, body: {} }]
        : []),
      { operation: "update", body: value },
    ];
  }
  async travel(redo = false) {
    if (this.busy) return;
    this.close();
    let cmd = (redo ? this.redoStack : this.undoStack).at(-1);
    if (!cmd) return;
    this.busy = true;
    this.error = undefined;
    try {
      let c = cmd.controller;
      await c.flush();
      const latest = (redo ? this.redoStack : this.undoStack).at(-1);
      if (!latest) return;
      if (latest !== cmd) {
        cmd = latest;
        c = cmd.controller;
        await c.flush();
      }
      if (c.hasPending() || c.snapshot().phase === "conflict")
        throw Error("history_conflict");
      const run = (cmd.travel ??= {
        redo,
        steps: this.steps(cmd, redo),
        index: 0,
      });
      if (run.redo !== redo) throw Error("history_conflict");
      while (run.index < run.steps.length) {
        const step = run.steps[run.index];
        let result = run.pendingKey
          ? c.resultFor(run.pendingKey)
          : await c.operation(step.operation, step.body, true);
        if (!result) {
          run.pendingKey = c.pendingWrite()?.key ?? run.pendingKey;
          throw Error("history_conflict");
        }
        if ("text" in result) cmd.conversion = result;
        run.pendingKey = undefined;
        run.index++;
      }
      c.restoreSelection(redo ? cmd.selectionAfter : cmd.selectionBefore);
      const from = redo ? this.redoStack : this.undoStack,
        to = redo ? this.undoStack : this.redoStack,
        index = from.indexOf(cmd);
      if (index >= 0) {
        from.splice(index, 1);
        delete cmd.travel;
        to.push(cmd);
      }
    } catch (error) {
      this.error = error;
    } finally {
      this.busy = false;
    }
  }
}
