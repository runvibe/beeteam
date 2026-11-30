import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { setLocalePreference } from "@/i18n";
import { NoteEditor, type NoteEditorMode } from "./note-editor";
import { supported } from "@/test/note-markdown";

function Harness({ initial = supported, changed = vi.fn() } = {}) {
  const [value, setValue] = useState(initial);
  const [mode, setMode] = useState<NoteEditorMode>("visual");
  return (
    <NoteEditor
      value={value}
      mode={mode}
      onModeChange={setMode}
      onChange={(next) => {
        setValue(next);
        changed(next);
      }}
    />
  );
}

describe("note editor", () => {
  it("starts in visual mode under StrictMode and switches to a real Markdown source editor without an edit", async () => {
    setLocalePreference("en");
    const changed = vi.fn();
    render(
      <StrictMode>
        <Harness changed={changed} />
      </StrictMode>,
    );
    expect(
      await screen.findByRole("textbox", { name: "Visual editor" }),
    ).toBeVisible();
    expect(screen.getByRole("heading", { name: "Café 🐝" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Markdown" }));
    expect(
      await screen.findByRole("textbox", { name: "Markdown editor" }),
    ).toBeVisible();
    expect(document.querySelector(".cm-lineNumbers")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Visual$/ }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Café 🐝" })).toBeVisible(),
    );
    expect(changed).not.toHaveBeenCalled();
  });

  it("offers a safe read-only preview for unsupported source", async () => {
    setLocalePreference("en");
    const changed = vi.fn();
    render(
      <Harness
        initial={
          "# Protected\n\n<iframe src='https://example.com'></iframe>\n\n[unsafe](javascript:alert%281%29)"
        }
        changed={changed}
      />,
    );
    expect(await screen.findByText(/Open Markdown to edit/)).toBeVisible();
    expect(screen.getByRole("heading", { name: "Protected" })).toBeVisible();
    expect(document.querySelector("iframe")).toBeNull();
    expect(screen.getByText("unsafe")).not.toHaveAttribute("href");
    expect(changed).not.toHaveBeenCalled();
  });
});
