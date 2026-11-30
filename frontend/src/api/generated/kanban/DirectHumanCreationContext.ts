// Generated from contracts/kanban-openapi.yaml. Do not edit.
export type DirectHumanCreationContext = {
  /** @enum {string} */
  mode: "manual" | "automatic";
  /** @enum {string} */
  source: "direct-human";
  /** Format: uuid */
  confirmationId: string;
};
