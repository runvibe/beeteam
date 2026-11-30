import { describe, expect, it } from "vitest";
import { createVisualAdapter } from "./editor-adapter";
import { markdownStructure } from "./markdown-codec";
import { supported } from "@/test/note-markdown";

describe("Milkdown adapter", () => {
  it("keeps original bytes until an actual edit, then preserves the supported structure", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const changes: string[] = [];
    const adapter = await createVisualAdapter(
      host,
      supported,
      (value) => changes.push(value),
      {},
    );
    try {
      expect(adapter.getMarkdown()).toBe(supported);
      expect(adapter.visualEditable).toBe(true);
      expect(changes).toEqual([]);
      adapter.view.dispatch(adapter.view.state.tr.insertText("!", 6));
      expect(changes).toHaveLength(1);
      expect(markdownStructure(changes[0])).toBe(
        markdownStructure(supported.replace("Café 🐝", "Café !🐝")),
      );
    } finally {
      await adapter.destroy();
      host.remove();
    }
  });

  it.each([
    "---\ntitle: Local\n---\n\nbody",
    "A [[Page|label]] link",
    "---\n---\n\nbody",
    "---\ntitle: Local\n...\n\nbody",
    "[[Page|some *italic* label]]",
  ])(
    "preserves unsupported source if an unrelated visual transaction is attempted",
    async (markdown) => {
      const host = document.createElement("div");
      const changes: string[] = [];
      const adapter = await createVisualAdapter(
        host,
        markdown,
        (change) => changes.push(change),
        {},
      );
      try {
        expect(adapter.view.editable).toBe(false);
        adapter.view.dispatch(adapter.view.state.tr.insertText("Unrelated", 1));
        expect(adapter.getMarkdown()).toBe(markdown);
        expect(changes).toEqual([]);
      } finally {
        await adapter.destroy();
      }
    },
  );
  it("keeps empty notes empty unless edited", async () => {
    const host = document.createElement("div");
    const adapter = await createVisualAdapter(host, "", () => {}, {});
    try {
      expect(adapter.getMarkdown()).toBe("");
      expect(adapter.visualEditable).toBe(true);
    } finally {
      await adapter.destroy();
    }
  });
});
