import { it, expect, vi } from "vitest";
import { render, fireEvent, screen, waitFor } from "@testing-library/react";
import { TextItem } from "./text-item";
import { TextSession } from "./use-board-texts";
import { summaryOf } from "./types";
vi.mock("./draft-store", () => ({
  textDraftStore: {
    save: async () => {},
    remove: async () => {},
    list: async () => [],
    load: async () => null,
  },
}));
const base = {
  id: "text",
  boardId: "board",
  version: 1,
  content: "abc",
  style: {
    fontSize: 20,
    fontWeight: 400,
    align: "left" as const,
    color: "default",
  },
  frame: { x: 0, y: 0, w: 336, h: 144, z: 0 },
  deletedAt: null,
  convertedAt: null,
  convertedNoteId: null,
  conversionId: null,
};
it("keeps the IME editor mounted on Escape and finishes with Ctrl+Enter after composition", async () => {
  const s = new TextSession("board", { write: async () => base } as never);
  s.lease.status = "owner";
  s.add("draft", base, {
    format: "board-text",
    boardId: "board",
    buffer: base,
    base,
    revision: 0,
    dirty: false,
  });
  render(
    <ul>
      <TextItem
        text={summaryOf(base)}
        session={s}
        selected
        select={() => {}}
        camera={{ x: 0, y: 0, scale: 1 }}
        readOnly={false}
        statuses={new Map()}
        refresh={() => {}}
      />
    </ul>,
  );
  fireEvent.doubleClick(screen.getByRole("listitem"));
  const editor = screen.getByRole("textbox");
  fireEvent.compositionStart(editor);
  fireEvent.keyDown(editor, { key: "Escape", isComposing: true });
  expect(editor).toBeInTheDocument();
  fireEvent.compositionEnd(editor);
  fireEvent.keyDown(editor, { key: "Enter", ctrlKey: true });
  await waitFor(() =>
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument(),
  );
});
