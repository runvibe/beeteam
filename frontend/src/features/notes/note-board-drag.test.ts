import { expect, it, vi } from "vitest";
import { noteDropPosition } from "./note-board-drag";
it("uses card midpoints for before/after previews and excludes the source", () => {
  const column = document.createElement("section");
  column.innerHTML = '<article data-note-id="source"></article><article data-note-id="a"></article><article data-note-id="b"></article>';
  Array.from(column.children).forEach((card, i) => vi.spyOn(card, "getBoundingClientRect").mockReturnValue({ top: 100 + i * 100, height: 80, bottom: 180 + i * 100 } as DOMRect));
  expect(noteDropPosition(column, 230, "source", true).beforeNoteId).toBe("a");
  expect(noteDropPosition(column, 250, "source", true).beforeNoteId).toBe("b");
  expect(noteDropPosition(column, 390, "source", true).beforeNoteId).toBeNull();
  expect(noteDropPosition(column, 390, "source", false).beforeNoteId).toBe("b");
});

it("does not append behind unloaded notes when the source is the only loaded card", () => {
  const column = document.createElement("section");
  column.innerHTML = '<article data-note-id="source"></article>';
  expect(noteDropPosition(column, 300, "source", false).valid).toBe(false);
  expect(noteDropPosition(column, 300, "source", true).valid).toBe(true);
});
