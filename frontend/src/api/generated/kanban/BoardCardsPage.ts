// Generated from contracts/kanban-openapi.yaml. Do not edit.
export type BoardCardsPage = {
  items: import("./BoardCard").BoardCard[];
  total: number;
  taskTotal: number;
  noteTotal: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  nextOffset: number | null;
};
