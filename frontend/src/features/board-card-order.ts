/** The visual board order is shared by notes and tasks, regardless of task parent. */
const selector = "[data-note-id], [data-board-task-id]";
const idOf = (card: HTMLElement) => card.dataset.noteId ?? card.dataset.boardTaskId!;

export function mixedDropPosition(column: HTMLElement, y: number, movingId: string, canAppend: boolean) {
  const cards = Array.from(column.querySelectorAll<HTMLElement>(selector)).filter(card => idOf(card) !== movingId);
  const placeholder = column.querySelector<HTMLElement>("[data-board-insertion-placeholder]");
  const hole = placeholder?.getBoundingClientRect();
  const gap = placeholder?.parentElement ? parseFloat(getComputedStyle(placeholder.parentElement).rowGap) || 0 : 0;
  // Ignore the space opened by our own preview when comparing card midpoints.
  // Inside that space, retain its anchor instead of oscillating between neighbors.
  if (hole && hole.height > 0 && y >= hole.top && y <= hole.bottom + gap) {
    const anchor = placeholder!.dataset.beforeCardId || null;
    if (anchor === null ? canAppend : cards.some(card => idOf(card) === anchor)) {
      return { valid: true, beforeCardId: anchor, top: hole.top - column.getBoundingClientRect().top + column.scrollTop };
    }
  }
  const offset = hole ? hole.height + gap : 0;
  const pointer = hole && y > hole.bottom ? y - offset : y;
  const before = cards.find(card => {
    const rect = card.getBoundingClientRect();
    const top = hole && rect.top >= hole.bottom ? rect.top - offset : rect.top;
    return pointer < top + rect.height / 2;
  });
  const last = cards.at(-1);
  const anchor = before ?? (!canAppend ? last : undefined);
  const scroll = column.querySelector<HTMLElement>(".kanban-column-scroll");
  const top = anchor?.getBoundingClientRect().top ?? last?.getBoundingClientRect().bottom ?? scroll?.getBoundingClientRect().top ?? column.getBoundingClientRect().top;
  return { valid: canAppend || cards.length > 0, beforeCardId: anchor ? idOf(anchor) : null, top: top - column.getBoundingClientRect().top + column.scrollTop };
}
