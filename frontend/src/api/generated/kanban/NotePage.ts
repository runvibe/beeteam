// Generated from contracts/kanban-openapi.yaml. Do not edit.
export type NotePage = {
  items: import("./NoteSummary").NoteSummary[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  nextOffset: number | null;
};
