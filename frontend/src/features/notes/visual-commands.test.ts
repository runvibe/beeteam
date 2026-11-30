import { expect, it } from "vitest";
import { TextSelection } from "@milkdown/kit/prose/state";
import { createVisualAdapter } from "./editor-adapter";
import {
  imageVisual,
  languageVisual,
  linkVisual,
  runVisualAction,
} from "./visual-commands";
import { markdownStructure } from "./markdown-codec";

function setup(value: string) {
  return createVisualAdapter(
    document.createElement("div"),
    value,
    () => {},
    {},
  );
}

it("edits an actual GFM table row and column alignment without dropping existing cells", async () => {
  const editor = await setup("| A | B |\n| --- | --- |\n| C | D |");
  try {
    let pos = 0;
    editor.view.state.doc.descendants((node, offset) => {
      if (node.isText && node.text === "D") pos = offset;
    });
    editor.view.dispatch(
      editor.view.state.tr.setSelection(
        TextSelection.create(editor.view.state.doc, pos),
      ),
    );
    expect(runVisualAction(editor.editor, "alignRight")).toBe(true);
    expect(runVisualAction(editor.editor, "addRow")).toBe(true);
    expect(runVisualAction(editor.editor, "addColumn")).toBe(true);
    const structure = JSON.parse(markdownStructure(editor.getMarkdown()));
    expect(structure.children[0].align).toContain("right");
    expect(structure.children[0].children).toHaveLength(3);
    expect(structure.children[0].children[0].children).toHaveLength(3);
    expect(editor.getMarkdown()).toContain("D");
  } finally {
    await editor.destroy();
  }
});

it("creates a checklist, toggles a real checkbox and supports Markdown link and code commands", async () => {
  const editor = await setup("Check this");
  try {
    expect(runVisualAction(editor.editor, "checklist")).toBe(true);
    expect(editor.getMarkdown()).toContain("[ ] Check this");
    const checkbox = editor.view.dom.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    expect(checkbox).toBeTruthy();
    checkbox!.checked = true;
    checkbox!.dispatchEvent(new Event("change", { bubbles: true }));
    expect(editor.getMarkdown()).toContain("[x] Check this");
    expect(linkVisual(editor.view, "javascript:alert(1)")).toBe(false);
    expect(imageVisual(editor.editor, "data:image/svg+xml,bad", "Bad")).toBe(
      false,
    );
    expect(linkVisual(editor.view, "https://example.com")).toBe(true);
    expect(editor.getMarkdown()).toContain("https://example.com");
  } finally {
    await editor.destroy();
  }

  const code = await setup("");
  try {
    expect(runVisualAction(code.editor, "codeBlock")).toBe(true);
    expect(languageVisual(code.editor, "rust")).toBe(true);
    expect(code.getMarkdown()).toContain("```rust");
  } finally {
    await code.destroy();
  }
});
