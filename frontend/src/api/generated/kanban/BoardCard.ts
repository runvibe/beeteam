// Generated from contracts/kanban-openapi.yaml. Do not edit.
export type BoardCard =
  | {
      /** @enum {string} */
      kind: "task";
      task: import("./Task").Task;
    }
  | {
      /** @enum {string} */
      kind: "note";
      note: import("./NoteSummary").NoteSummary;
    };
