import { it, expect } from "vitest";
import { validateDraft } from "./draft-store";
it("rejects previews and malformed recovered drafts without fabricating content", () => {
  expect(() =>
    validateDraft({
      format: "board-text",
      boardId: "board",
      buffer: { preview: "short" },
    }),
  ).toThrow();
  expect(() =>
    validateDraft({
      format: "note",
      boardId: "board",
      buffer: { content: "wrong" },
    }),
  ).toThrow();
});
