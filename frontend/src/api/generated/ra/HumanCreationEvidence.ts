// Generated from contracts/ra-openapi.yaml. Do not edit.
export type HumanCreationEvidence = {
  /** @enum {string} */
  mode: "manual";
  /** @enum {string} */
  source: "direct-human";
  /** Format: uuid */
  confirmationId: string;
  actor: {
    /** @enum {unknown} */
    actorKind: "human" | "agent";
    actorId: string | null;
  };
  /** Format: date-time */
  receivedAt: string;
};
