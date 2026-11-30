import { describe, expect, it } from "vitest";
import {
  inspectMarkdown,
  markdownStructure,
  safeNoteUrl,
} from "./markdown-codec";

import { supported } from "@/test/note-markdown";

describe("note Markdown fidelity", () => {
  it("accepts nested checklists, tables, escaped pipes, links, emoji and fenced code", () => {
    expect(inspectMarkdown(supported)).toEqual({
      visualEditable: true,
      reasons: [],
    });
    expect(markdownStructure(supported)).toContain("tableCell");
  });

  it.each([
    "<!-- a comment -->",
    "---\ntitle: Local\n---\n\nbody",
    "A [[Page|label]] link",
    "---\n---\n\nbody",
    "---\ntitle: Local\n...\n\nbody",
    "[[Page|some *italic* label]]",
    "<iframe src='https://example.com'></iframe>",
    ":::custom\nbody\n:::",
    "A :badge[x] note",
    "A footnote[^1]\n\n[^1]: definition",
    "[unsafe](javascript:alert%281%29)",
    "![bad](/relative.svg)",
    "[docs][id]\n\n[id]: https://example.com",
    "```ts linenos\nhello\n```",
  ])("protects unsupported source %s", (source) => {
    expect(inspectMarkdown(source).visualEditable).toBe(false);
  });

  it("preserves an HTML example and directives inside code literally", () => {
    expect(
      inspectMarkdown("```html\n<iframe>\n:::container\n```").visualEditable,
    ).toBe(true);
  });

  it("allows escaped and literal wikilink examples", () => {
    expect(inspectMarkdown(String.raw`\[\[Page|label]]`).visualEditable).toBe(
      true,
    );
    expect(inspectMarkdown("`[[Page|label]]`").visualEditable).toBe(true);
  });

  it("accepts safe links and restricts images to HTTP(S)", () => {
    expect(safeNoteUrl("/app/boards", false)).toBe("/app/boards");
    expect(safeNoteUrl("//example.com/a", true)).toBeUndefined();
    expect(safeNoteUrl("https://example.com/a", true)).toBe(
      "https://example.com/a",
    );
    expect(safeNoteUrl("java\nscript:alert(1)", false)).toBeUndefined();
    expect(safeNoteUrl("data:image/svg+xml,x", true)).toBeUndefined();
  });
});
