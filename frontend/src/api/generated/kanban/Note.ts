// Generated from contracts/kanban-openapi.yaml. Do not edit.
export type Note = {
  /** Format: uuid */
  id: string;
  /** Format: uuid */
  boardId: string;
  /** Format: uuid */
  statusId: string;
  /** @description One to 256 Unicode characters after trimming. U+0000 is rejected. */
  title: string;
  /** @enum {string} */
  contentFormat: "markdown";
  position: string;
  createdBy: import("./DeclaredActor").DeclaredActor;
  version: number;
  /** Format: date-time */
  createdAt: string;
  /** Format: date-time */
  updatedAt: string;
  archivedAt: string | null;
  deletedAt: string | null;
  /** @description UTF-8 Markdown source, up to 262144 bytes. U+0000 is rejected. */
  content: string;
};
