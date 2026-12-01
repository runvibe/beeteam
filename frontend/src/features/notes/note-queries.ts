import type { QueryClient } from "@tanstack/react-query";

const families = new Set([
  "board-cards",
  "board-cards-first",
  "archived-board-notes",
  "board-notes",
]);
export function invalidateNoteLists(
  client: QueryClient,
  boardId: string,
  noteId: string,
) {
  return client.invalidateQueries({
    predicate: ({ queryKey: [family, id] }) =>
      (id === boardId && typeof family === "string" && families.has(family)) ||
      (family === "note" && id === noteId),
  });
}
