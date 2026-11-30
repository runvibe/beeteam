import {
  Bold,
  Braces,
  Code2,
  Image,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  Redo2,
  Strikethrough,
  Table2,
  Undo2,
} from "lucide-react";
import type { ComponentType, FormEvent, ReactNode } from "react";
import { useState } from "react";
import { t as tr } from "@/i18n";
import {
  formats,
  type VisualAction,
  type visualContext,
} from "./visual-commands";

const inline = [
  ["bold", "notes.tools.bold", Bold],
  ["italic", "notes.tools.italic", Italic],
  ["strike", "notes.tools.strike", Strikethrough],
  ["inlineCode", "notes.tools.inlineCode", Code2],
] as const;
const table = [
  "addRow",
  "removeRow",
  "addColumn",
  "removeColumn",
  "removeTable",
  "alignLeft",
  "alignCenter",
  "alignRight",
] as const;
export type ToolbarContext = ReturnType<typeof visualContext>;
export type ToolbarForm = "link" | "image" | "language";

function ToolButton({
  label,
  icon: Icon,
  action,
  disabled,
  shortcut,
}: {
  label: string;
  icon: ComponentType<{ size?: number }>;
  action: () => void;
  disabled?: boolean;
  shortcut?: string;
}) {
  return (
    <button
      type="button"
      className="note-tool-button"
      title={label}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={action}
    >
      <Icon size={16} />
    </button>
  );
}

export function NoteToolbar({
  context,
  run,
  open,
  floating = false,
  children,
}: {
  context: ToolbarContext | null;
  run: (action: VisualAction) => void;
  open: (form: ToolbarForm) => void;
  floating?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={tr(floating ? "notes.selectionTools" : "notes.formatting")}
      className={floating ? "note-selection-toolbar" : "note-toolbar"}
    >
      {!floating && (
        <>
          <select
            aria-label={tr("notes.blockType")}
            value=""
            onChange={(event) => run(event.target.value as VisualAction)}
          >
            <option value="" disabled>
              {tr("notes.blockType")}
            </option>
            {formats.map((action) => (
              <option key={action} value={action}>
                {tr(`notes.tools.${action}`)}
              </option>
            ))}
          </select>
          <span className="note-tool-divider" />
        </>
      )}
      {inline.map(([action, label, icon]) => (
        <ToolButton
          key={action}
          icon={icon}
          label={tr(label)}
          shortcut={
            action === "bold"
              ? "Control+B Meta+B"
              : action === "italic"
                ? "Control+I Meta+I"
                : undefined
          }
          action={() => run(action)}
        />
      ))}
      <ToolButton
        icon={Link2}
        action={() => open("link")}
        label={tr("notes.link")}
        shortcut="Control+K Meta+K"
      />
      {!floating && (
        <>
          <ToolButton
            icon={Image}
            action={() => open("image")}
            label={tr("notes.image")}
          />
          <ToolButton
            icon={Table2}
            action={() => run("table")}
            label={tr("notes.tools.table")}
          />
          <span className="note-tool-divider" />
          {context?.listItem && (
            <>
              <ToolButton
                icon={IndentIncrease}
                action={() => run("indent")}
                label={tr("notes.tools.indent")}
              />
              <ToolButton
                icon={IndentDecrease}
                action={() => run("outdent")}
                label={tr("notes.tools.outdent")}
              />
            </>
          )}
          <ToolButton
            icon={Undo2}
            action={() => run("undo")}
            label={tr("notes.tools.undo")}
          />
          <ToolButton
            icon={Redo2}
            action={() => run("redo")}
            label={tr("notes.tools.redo")}
          />
          {context?.code != null && (
            <ToolButton
              icon={Braces}
              action={() => open("language")}
              label={tr("notes.codeLanguage")}
            />
          )}
          {context?.table && (
            <select
              aria-label={tr("notes.tableActions")}
              value=""
              onChange={(event) => run(event.target.value as VisualAction)}
            >
              <option disabled value="">
                {tr("notes.tableActions")}
              </option>
              {table.map((action) => (
                <option key={action} value={action}>
                  {tr(`notes.tools.${action}`)}
                </option>
              ))}
            </select>
          )}
          {children}
        </>
      )}
    </div>
  );
}

export function NoteToolbarForm({
  form,
  context,
  submit,
  close,
}: {
  form: ToolbarForm;
  context: ToolbarContext | null;
  submit: (value: string, alt: string) => boolean;
  close: () => void;
}) {
  const [value, setValue] = useState(
    form === "language"
      ? (context?.code ?? "")
      : form === "link"
        ? (context?.link ?? "")
        : "",
  );
  const [alt, setAlt] = useState("");
  const [invalid, setInvalid] = useState(false);
  const label = tr(form === "language" ? "notes.codeLanguage" : "notes.url");
  const apply = (event: FormEvent) => {
    event.preventDefault();
    if (submit(value.trim(), alt.trim())) close();
    else setInvalid(true);
  };
  return (
    <form
      className="note-inline-form"
      onSubmit={apply}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
    >
      <label>
        {label}
        <input
          autoFocus
          aria-invalid={invalid}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setInvalid(false);
          }}
        />
      </label>
      {form === "image" && (
        <label>
          {tr("notes.altText")}
          <input value={alt} onChange={(event) => setAlt(event.target.value)} />
        </label>
      )}
      <button type="submit">{tr("notes.apply")}</button>
      <button type="button" onClick={close}>
        {tr("notes.cancel")}
      </button>
      {invalid && (
        <span className="note-field-error" role="alert">
          {tr(
            form === "language" ? "notes.invalidLanguage" : "notes.invalidUrl",
          )}
        </span>
      )}
    </form>
  );
}
