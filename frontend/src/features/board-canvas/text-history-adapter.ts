import { v7 } from "uuid";
import type { TextSession } from "../board-text/use-board-texts";
import type { TextCommand } from "../board-text/history";
import type { CanvasHistory } from "./history";
import { nextCanvasOrder } from "./history-sequence";
export function attachTextHistory(text: TextSession, canvas: CanvasHistory) {
  const ids = new WeakMap<TextCommand, string>();
  const record = (command: TextCommand) => {
    let id = ids.get(command);
    if (!id) {
      id = v7();
      ids.set(command, id);
    }
    canvas.record({
      id,
      resourceKey: `text:${command.controller.draftId}`,
      order: command.order ?? nextCanvasOrder(),
      bytes: () => {
        const { controller: _, ...data } = command;
        return new TextEncoder().encode(JSON.stringify(data)).length;
      },
      undo: async () => {
        if (text.history.undoStack.at(-1) !== command)
          throw Error("history_changed");
        await text.history.travel();
        if (text.history.error) throw text.history.error;
      },
      redo: async () => {
        if (text.history.redoStack.at(-1) !== command)
          throw Error("history_changed");
        await text.history.travel(true);
        if (text.history.error) throw text.history.error;
      },
      dispose: () => {
        text.history.undoStack = text.history.undoStack.filter(
          (c) => c !== command,
        );
        text.history.redoStack = text.history.redoStack.filter(
          (c) => c !== command,
        );
      },
    });
  };
  text.history.managed = true;
  text.history.onRecord = record;
  text.history.onInvalidate = (c) => canvas.invalidate(`text:${c.draftId}`);
  text.history.undoStack.forEach(record);
}
