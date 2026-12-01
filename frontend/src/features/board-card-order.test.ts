import { expect, it, vi } from "vitest";
import { mixedDropPosition } from "./board-card-order";

function rect(top: number, height = 80) { return { top, height, bottom: top + height } as DOMRect; }
function column() {
  const element = document.createElement("section");
  element.innerHTML = '<div class="kanban-column-scroll" style="row-gap:10px"><article data-note-id="note-a"></article><article data-board-task-id="task-a" data-parent-id="root-a"></article><article data-note-id="note-b"></article><article data-board-task-id="task-b" data-parent-id="root-b"></article></div>';
  Array.from(element.firstElementChild!.children).forEach((card, i) => vi.spyOn(card, "getBoundingClientRect").mockReturnValue(rect(100 + i * 100)));
  return element;
}

it("inserts either card kind before, between and after all kinds without filtering task parents", () => {
  const element = column();
  expect(mixedDropPosition(element, 110, "task-b", true).beforeCardId).toBe("note-a");
  expect(mixedDropPosition(element, 250, "task-b", true).beforeCardId).toBe("note-b");
  expect(mixedDropPosition(element, 210, "note-b", true).beforeCardId).toBe("task-a");
  expect(mixedDropPosition(element, 350, "note-b", true).beforeCardId).toBe("task-b");
  expect(mixedDropPosition(element, 500, "task-a", true).beforeCardId).toBeNull();
});

it("never appends past an unloaded mixed tail or anchors to the source", () => {
  const element = column();
  expect(mixedDropPosition(element, 500, "note-b", false)).toMatchObject({ valid: true, beforeCardId: "task-b" });
  element.innerHTML = '<article data-note-id="source"></article>';
  expect(mixedDropPosition(element, 500, "source", false).valid).toBe(false);
  expect(mixedDropPosition(element, 500, "source", true)).toMatchObject({ valid: true, beforeCardId: null });
});

it("keeps the insertion stable inside its space and ignores its own displacement at neighboring midpoints", () => {
  const element = column();
  const scroll = element.firstElementChild!;
  const placeholder = document.createElement("div");
  placeholder.dataset.boardInsertionPlaceholder = "";
  placeholder.dataset.beforeCardId = "task-a";
  scroll.insertBefore(placeholder, scroll.children[1]);
  vi.spyOn(placeholder, "getBoundingClientRect").mockReturnValue(rect(200));
  vi.mocked(scroll.children[2].getBoundingClientRect).mockReturnValue(rect(290));
  vi.mocked(scroll.children[3].getBoundingClientRect).mockReturnValue(rect(390));
  vi.mocked(scroll.children[4].getBoundingClientRect).mockReturnValue(rect(490));
  for (const y of [200, 240, 280, 289, 320]) expect(mixedDropPosition(element, y, "moving", true).beforeCardId).toBe("task-a");
  expect(mixedDropPosition(element, 340, "moving", true).beforeCardId).toBe("note-b");
  expect(mixedDropPosition(element, 110, "moving", true).beforeCardId).toBe("note-a");
});

it("keeps append preview stable while the column is scrolled", () => {
  const element = column();
  element.scrollTop = 35;
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(rect(40, 500));
  const placeholder = document.createElement("div");
  placeholder.dataset.boardInsertionPlaceholder = "";
  placeholder.dataset.beforeCardId = "";
  element.firstElementChild!.appendChild(placeholder);
  vi.spyOn(placeholder, "getBoundingClientRect").mockReturnValue(rect(490, 140));
  expect(mixedDropPosition(element, 550, "moving", true)).toEqual({ valid: true, beforeCardId: null, top: 485 });
});
