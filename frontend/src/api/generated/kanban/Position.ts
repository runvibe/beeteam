// Generated from contracts/kanban-openapi.yaml. Do not edit.
export type Position = {
  /** @description Explicit human organization without execution. Requires a declared human actor, UUIDv7 Idempotency-Key and If-Match. Preserves progress and currentSummary; currentSummary must be omitted. */
  manual?: boolean;
  currentSummary?: import("./CurrentSummaryInput").CurrentSummaryInput;
  /** Format: uuid */
  statusId: string;
  /** Format: uuid */
  beforeTaskId: string | null;
};
