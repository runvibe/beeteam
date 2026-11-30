// Generated from contracts/kanban-openapi.yaml. Do not edit.
export type CreateNote = {
  /** @description One to 256 Unicode characters after trimming. U+0000 is rejected. */
  title: string;
  /** @description UTF-8 Markdown source, up to 262144 bytes. U+0000 is rejected. */
  content: string;
  /** Format: uuid */
  statusId: string;
};
