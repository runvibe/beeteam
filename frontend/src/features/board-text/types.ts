export type TextStyle = {
  fontSize: number;
  fontWeight: number;
  align: "left" | "center" | "right";
  color: string;
};
export type TextFrame = {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
};
export type TextBuffer = {
  content: string;
  style: TextStyle;
  frame: TextFrame;
};
export type BoardText = TextBuffer & {
  id: string;
  boardId: string;
  version: number;
  deletedAt: string | null;
  convertedAt: string | null;
  convertedNoteId: string | null;
  conversionId: string | null;
};
export type TextSummary = Omit<BoardText, "content"> & {
  preview: string;
  previewTruncated: boolean;
};
export type Conversion = {
  text: BoardText;
  note: { id: string; version: number; deletedAt: string | null };
  conversionId: string;
  suggestedFrame: TextFrame;
};
export type TextWrite = {
  history?: true;
  order?: number;
  key: string;
  revision: number;
  boardId: string;
  textId?: string;
  version?: number;
  operation:
    | "create"
    | "update"
    | "delete"
    | "restore"
    | "convert-to-note"
    | "conversion/undo"
    | "conversion/redo";
  body: object;
};
export type TextDraft = {
  format: "board-text";
  boardId: string;
  buffer: TextBuffer;
  revision: number;
  base?: BoardText;
  pending?: TextWrite;
  receipt?: Conversion;
  dirty: boolean;
};
export const defaultStyle: TextStyle = {
  fontSize: 20,
  fontWeight: 400,
  align: "left",
  color: "default",
};
export const bufferOf = (t: TextBuffer): TextBuffer => ({
  content: t.content,
  style: { ...t.style },
  frame: { ...t.frame },
});
export const summaryOf = (t: BoardText): TextSummary => {
  const { content, ...rest } = t;
  const chars = Array.from(content);
  return {
    ...rest,
    preview: chars.slice(0, 512).join(""),
    previewTruncated: chars.length > 512,
  };
};
