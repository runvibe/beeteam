import type { TextBuffer, Conversion } from "./types";
import type { TextController } from "./save-controller";
export type TextCommand = {
  controller: TextController;
  before: TextBuffer | null;
  after: TextBuffer | null;
  kind: "typing" | "change" | "conversion";
  time: number;
  conversion?: Conversion;
  selectionBefore?: [number, number];
  selectionAfter?: [number, number];
};
export class TextHistory {
  undoStack: TextCommand[] = [];
  redoStack: TextCommand[] = [];
  busy = false;
  error?: unknown;
  private boundary = true;
  close() {
    this.boundary = true;
  }
  record(command: TextCommand) {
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
    while (this.undoStack.length > 100 || this.bytes() > 8 * 1024 * 1024)
      this.undoStack.shift();
  }
  private bytes() {
    return new TextEncoder().encode(
      JSON.stringify(
        [...this.undoStack, ...this.redoStack].map(
          ({ before, after, conversion }) => ({
            conversion,
            before,
            after,
          }),
        ),
      ),
    ).length;
  }
  async travel(redo = false) {
    if (this.busy) return;
    this.close();
    const from = redo ? this.redoStack : this.undoStack,
      to = redo ? this.undoStack : this.redoStack;
    const cmd = from.at(-1);
    if (!cmd) return;
    this.busy = true;
    this.error = undefined;
    try {
      const c = cmd.controller;
      await c.flush();
      if (c.hasPending() || c.snapshot().phase === "conflict")
        throw Error("history_conflict");
      if (cmd.kind === "conversion") {
        const conversion = cmd.conversion!;
        const result = await c.operation(
          redo ? "conversion/redo" : "conversion/undo",
          {
            conversionId: conversion.conversionId,
            expectedNoteVersion: conversion.note.version,
          },
        );
        if (!result || !("text" in result)) throw Error("history_conflict");
        cmd.conversion = result;
      } else {
        const value = redo ? cmd.after : cmd.before;
        if (value === null) {
          if (c.snapshot().base) {
            if (!(await c.operation("delete"))) throw Error("history_conflict");
          } else c.edit({ ...c.snapshot().buffer, content: "" });
        } else {
          if (c.snapshot().base?.deletedAt && !(await c.operation("restore")))
            throw Error("history_conflict");
          c.edit(value);
          await c.flush();
          if (c.hasPending() || c.snapshot().phase !== "saved")
            throw Error("history_conflict");
        }
      }
      c.restoreSelection(redo ? cmd.selectionAfter : cmd.selectionBefore);
      from.pop();
      to.push(cmd);
    } catch (error) {
      this.error = error;
    } finally {
      this.busy = false;
    }
  }
}
