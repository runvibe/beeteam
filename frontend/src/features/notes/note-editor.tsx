import { useEffect, useId, useRef, useState } from "react";
import { Code2, FileText, WrapText } from "lucide-react";
import type { EditorView } from "@milkdown/kit/prose/view";
import { useLocale, t as tr } from "@/i18n";
import {
  createVisualAdapter,
  type NoteEditorChange,
  type VisualAdapter,
} from "./editor-adapter";
import { inspectMarkdown } from "./markdown-codec";
import { NotePreview } from "./note-preview";
import {
  NoteToolbar,
  NoteToolbarForm,
  type ToolbarContext,
  type ToolbarForm,
} from "./note-toolbar";
import { createSourceAdapter } from "./source-adapter";
import {
  formats,
  imageVisual,
  languageVisual,
  linkVisual,
  runVisualAction,
  visualContext,
  type VisualAction,
} from "./visual-commands";
import "./notes.css";

export type NoteEditorMode = "visual" | "markdown";
type Checkpoint = { mode: NoteEditorMode; value: string };
type Props = {
  value: string;
  onChange: (value: string, change: NoteEditorChange) => void;
  mode: NoteEditorMode;
  onModeChange: (mode: NoteEditorMode) => void;
  readOnly?: boolean;
  onComposition?: (active: boolean) => void;
};
type Position = { x: number; y: number };
type Menu = {
  query: string;
  index: number;
  position: Position;
  from: number;
  to: number;
};

function anchor(
  view: EditorView,
  pos: number,
  host: HTMLElement | null,
  above: boolean,
): Position {
  if (!host) return { x: 0, y: 0 };
  try {
    const point = view.coordsAtPos(pos);
    const bounds = host.getBoundingClientRect();
    return {
      x: Math.max(8, Math.min(point.left - bounds.left, bounds.width - 236)),
      y: above ? point.top - bounds.top - 8 : point.bottom - bounds.top + 4,
    };
  } catch {
    return { x: 8, y: 36 };
  }
}

export function NoteEditor(props: Props) {
  const lang = useLocale();
  const settings = useRef(props);
  settings.current = props;
  const { value, mode, readOnly = false, onModeChange } = props;
  const host = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const visual = useRef<VisualAdapter | null>(null);
  const source = useRef<ReturnType<typeof createSourceAdapter> | null>(null);
  const modeUndo = useRef<{ undo: Checkpoint[]; redo: Checkpoint[] }>({
    undo: [],
    redo: [],
  });
  const [wrap, setWrap] = useState(true);
  const [preview, setPreview] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(false);
  const [context, setContext] = useState<ToolbarContext | null>(null);
  const [selection, setSelection] = useState<Position | null>(null);
  const [form, setForm] = useState<ToolbarForm | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const slashState = useRef<Menu | null>(null);
  const slashDismissed = useRef<number | null>(null);
  const menuId = useId();

  function setSlash(next: Menu | null) {
    slashState.current = next;
    setMenu(next);
  }
  function command(action: VisualAction) {
    const adapter = visual.current;
    if (!adapter?.view.editable) return;
    if (action === "undo" && !runVisualAction(adapter.editor, action))
      checkpoint("undo");
    else if (action === "redo" && !runVisualAction(adapter.editor, action))
      checkpoint("redo");
    else if (action !== "undo" && action !== "redo")
      runVisualAction(adapter.editor, action);
    adapter.focus();
  }
  function checkpoint(direction: "undo" | "redo") {
    if (settings.current.readOnly) return false;
    const previous = modeUndo.current[direction].pop();
    if (!previous) return false;
    const current = settings.current;
    const opposite = direction === "undo" ? "redo" : "undo";
    modeUndo.current[opposite].push({
      mode: current.mode,
      value: current.value,
    });
    if (current.value !== previous.value)
      current.onChange(previous.value, { userEdit: true, composing: false });
    current.onModeChange(previous.mode);
    return true;
  }
  function switchMode(next: NoteEditorMode) {
    if (next === mode) return;
    if (!readOnly) {
      modeUndo.current.undo.push({ mode, value });
      if (modeUndo.current.undo.length > 20) modeUndo.current.undo.shift();
      modeUndo.current.redo = [];
    }
    onModeChange(next);
  }
  function slashFormats(query: string) {
    return formats.filter(
      (action) =>
        tr(`notes.tools.${action}`)
          .toLocaleLowerCase()
          .includes(query.toLocaleLowerCase()) ||
        action.toLowerCase().includes(query.toLowerCase()),
    );
  }
  function selectSlash(view: EditorView, current: Menu, action: VisualAction) {
    slashDismissed.current = current.from;
    setSlash(null);
    view.dispatch(view.state.tr.delete(current.from, current.to));
    command(action);
  }
  function handleKey(view: EditorView, event: KeyboardEvent) {
    if (!view.editable || event.isComposing || view.composing) return false;
    const current = slashState.current;
    if (current) {
      const actions = slashFormats(current.query);
      if (event.key === "Escape") {
        slashDismissed.current = current.from;
        setSlash(null);
        return true;
      }
      if (
        (event.key === "ArrowDown" || event.key === "ArrowUp") &&
        actions.length
      ) {
        setSlash({
          ...current,
          index:
            (current.index +
              (event.key === "ArrowDown" ? 1 : -1) +
              actions.length) %
            actions.length,
        });
        return true;
      }
      if (event.key === "Enter" && actions[current.index]) {
        selectSlash(view, current, actions[current.index]);
        return true;
      }
    }
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return false;
    if (event.key.toLowerCase() === "k") {
      setForm("link");
      return true;
    }
    if (event.key.toLowerCase() === "z") {
      const context = visualContext(view);
      if (event.shiftKey ? !context.redo : !context.undo)
        return checkpoint(event.shiftKey ? "redo" : "undo");
    }
    return false;
  }
  function onSelection(view: EditorView) {
    const current = visualContext(view);
    setContext((old) =>
      old && JSON.stringify(old) === JSON.stringify(current) ? old : current,
    );
    setSelection(
      current.selected
        ? anchor(view, view.state.selection.from, panel.current, true)
        : null,
    );
    const slash = current.slash;
    if (!slash) {
      slashDismissed.current = null;
      if (slashState.current) setSlash(null);
    } else if (
      slashDismissed.current !== slash.from &&
      view.editable &&
      !view.composing
    ) {
      const existing = slashState.current;
      if (
        !existing ||
        existing.query !== slash.query ||
        existing.from !== slash.from
      )
        setSlash({
          ...slash,
          index: 0,
          position: anchor(view, slash.to, panel.current, false),
        });
    }
  }

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const mount = document.createElement("div");
    parent.append(mount);
    let active = true;
    setPreview(false);
    setNotice(false);
    setForm(null);
    setSlash(null);
    setSelection(null);
    setContext(null);
    setLoading(true);
    const update = (content: string, change: NoteEditorChange) => {
      if (!active) return;
      modeUndo.current.redo = [];
      settings.current.onChange(content, change);
    };
    const compose = (state: boolean) => {
      if (active) settings.current.onComposition?.(state);
    };
    if (mode === "markdown") {
      const adapter = createSourceAdapter(
        mount,
        settings.current.value,
        update,
        {
          readOnly: settings.current.readOnly ?? false,
          wrap,
          label: tr("notes.markdownEditor"),
          onComposition: compose,
          undoMode: () => checkpoint("undo"),
          redoMode: () => checkpoint("redo"),
        },
      );
      source.current = adapter;
      setLoading(false);
      return () => {
        active = false;
        source.current = null;
        adapter.destroy();
        mount.remove();
      };
    }
    const initial = settings.current.value;
    if (!inspectMarkdown(initial).visualEditable) {
      setPreview(true);
      setLoading(false);
      return () => {
        active = false;
        mount.remove();
      };
    }
    let instance: VisualAdapter | undefined;
    void createVisualAdapter(mount, initial, update, {
      readOnly: () => settings.current.readOnly ?? false,
      label: tr("notes.visualEditor"),
      checklistLabel: (checked) =>
        tr(checked ? "notes.uncheckItem" : "notes.checkItem"),
      onComposition: compose,
      onKeyDown: (view, event) => active && handleKey(view, event),
      onSelection: (view) => {
        if (active) onSelection(view);
      },
      onPasteSimplified: () => {
        if (active) setNotice(true);
      },
    })
      .then((adapter) => {
        if (!active) {
          void adapter.destroy();
          return;
        }
        instance = adapter;
        visual.current = adapter;
        adapter.load(settings.current.value);
        setPreview(!adapter.visualEditable);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setPreview(true);
        setLoading(false);
      });
    return () => {
      active = false;
      visual.current = null;
      void instance?.destroy();
      mount.remove();
    };
    // Adapters persist through buffer, locale, and preference updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    source.current?.load(value);
    const adapter = visual.current;
    if (adapter) {
      adapter.load(value);
      setPreview(!adapter.visualEditable);
    }
  }, [value]);

  useEffect(() => {
    visual.current?.configure(tr("notes.visualEditor"));
    source.current?.configure({
      readOnly,
      wrap,
      label: tr("notes.markdownEditor"),
    });
  }, [readOnly, wrap, lang]);

  const applyForm = (input: string, alt: string) => {
    const adapter = visual.current;
    if (!adapter || !form || !adapter.view.editable) return false;
    if (form === "link") return linkVisual(adapter.view, input);
    if (form === "image") return imageVisual(adapter.editor, input, alt);
    return languageVisual(adapter.editor, input);
  };
  const closeForm = () => {
    setForm(null);
    visual.current?.focus();
  };
  const actions = menu ? slashFormats(menu.query) : [];
  const visible = mode === "visual" && !preview && !loading;
  const canFormat = visible && !readOnly;

  return (
    <section className="note-editor" aria-label={tr("notes.document")}>
      <div className="note-editor-header">
        <div
          className="note-mode-switch"
          role="group"
          aria-label={tr("notes.editorMode")}
        >
          <button
            type="button"
            aria-pressed={mode === "visual"}
            onClick={() => switchMode("visual")}
          >
            <FileText size={15} />
            {tr("notes.visual")}
          </button>
          <button
            type="button"
            aria-pressed={mode === "markdown"}
            onClick={() => switchMode("markdown")}
          >
            <Code2 size={15} />
            {tr("notes.markdown")}
          </button>
        </div>
        {mode === "markdown" && (
          <button
            type="button"
            aria-pressed={wrap}
            className="note-wrap"
            onClick={() => setWrap(!wrap)}
          >
            <WrapText size={15} />
            {tr("notes.wrapLines")}
          </button>
        )}
        {!readOnly && modeUndo.current.undo.length > 0 && (
          <button
            type="button"
            className="note-wrap note-mode-undo"
            onClick={() => checkpoint("undo")}
          >
            {tr("notes.undoMode")}
          </button>
        )}
      </div>
      {canFormat && (
        <NoteToolbar context={context} run={command} open={setForm} />
      )}
      {canFormat && form && (
        <NoteToolbarForm
          key={form}
          form={form}
          context={context}
          submit={applyForm}
          close={closeForm}
        />
      )}
      {loading && (
        <p role="status" className="note-editor-notice">
          {tr("notes.editorLoading")}
        </p>
      )}
      {noteNotice(preview, notice)}
      {mode === "visual" && preview && <NotePreview value={value} />}
      <div
        ref={panel}
        className="note-editor-panel"
        hidden={mode === "visual" && preview}
      >
        <div
          ref={host}
          className={
            mode === "visual"
              ? "note-prose note-visual-host"
              : "note-source-host"
          }
        />
        {canFormat && selection && !form && !menu && (
          <div
            className="note-floating-anchor"
            style={{ left: selection.x, top: selection.y }}
          >
            <NoteToolbar
              context={context}
              run={command}
              open={setForm}
              floating
            />
          </div>
        )}
        {canFormat && menu && actions.length > 0 && (
          <div
            className="note-slash-menu"
            id={menuId}
            style={{ left: menu.position.x, top: menu.position.y }}
            role="group"
            aria-label={tr("notes.blockMenu")}
          >
            {actions.map((action, index) => (
              <button
                type="button"
                key={action}
                aria-current={index === menu.index ? "true" : undefined}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (visual.current)
                    selectSlash(visual.current.view, menu, action);
                }}
              >
                {tr(`notes.tools.${action}`)}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function noteNotice(preview: boolean, notice: boolean) {
  if (preview)
    return (
      <p className="note-editor-notice" role="status">
        {tr("notes.unsupportedMarkdown")}
      </p>
    );
  if (notice)
    return (
      <p className="note-editor-notice" role="status">
        {tr("notes.simplifiedPaste")}
      </p>
    );
  return null;
}
