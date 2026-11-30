import {
  indentMore,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import {
  Annotation,
  Compartment,
  EditorState,
  Prec,
  Transaction,
} from "@codemirror/state";
import { basicSetup, EditorView } from "codemirror";
import { keymap } from "@codemirror/view";
import type { NoteEditorAdapter, NoteEditorChange } from "./editor-adapter";

const external = Annotation.define<boolean>();

export function createSourceAdapter(
  root: HTMLElement,
  initial: string,
  onChange: (value: string, change: NoteEditorChange) => void,
  options: {
    readOnly: boolean;
    wrap: boolean;
    label: string;
    onComposition: (active: boolean) => void;
    undoMode: () => boolean;
    redoMode: () => boolean;
  },
) {
  let current = initial;
  let composing = false;
  const configuration = new Compartment();
  const settings = new Compartment();
  const language = (value: string) =>
    EditorState.lineSeparator.of(
      value.includes("\r\n") && !/(^|[^\r])\n/.test(value) ? "\r\n" : "\n",
    );
  const view = new EditorView({
    parent: root,
    state: EditorState.create({
      doc: initial,
      extensions: [
        basicSetup,
        markdown(),
        Prec.high(
          keymap.of([
            {
              key: "Mod-z",
              run: (editor) =>
                undoDepth(editor.state) ? undo(editor) : options.undoMode(),
            },
            {
              key: "Mod-Shift-z",
              run: (editor) =>
                redoDepth(editor.state) ? redo(editor) : options.redoMode(),
            },
            { key: "Mod-]", run: indentMore },
            {
              key: "Tab",
              run: (editor) =>
                editor.state.selection.ranges.some((range) => !range.empty) &&
                indentMore(editor),
            },
          ]),
        ),
        configuration.of(language(initial)),
        settings.of(inputSettings(options)),
        EditorView.updateListener.of((update) => {
          if (
            !update.docChanged ||
            update.transactions.every((tx) => tx.annotation(external))
          )
            return;
          current = update.state.sliceDoc();
          onChange(current, { userEdit: true, composing });
        }),
        EditorView.domEventHandlers({
          compositionstart() {
            composing = true;
            options.onComposition(true);
          },
          compositionend() {
            composing = false;
            options.onComposition(false);
          },
        }),
      ],
    }),
  });
  return {
    view,
    getMarkdown: () => current,
    focus: () => view.focus(),
    destroy: () => view.destroy(),
    load(value: string) {
      if (value === current) return;
      current = value;
      view.dispatch({
        effects: configuration.reconfigure(language(value)),
        annotations: external.of(true),
      });
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
        annotations: [external.of(true), Transaction.addToHistory.of(false)],
      });
    },
    configure(next: Pick<typeof options, "readOnly" | "wrap" | "label">) {
      view.dispatch({ effects: settings.reconfigure(inputSettings(next)) });
    },
  } satisfies NoteEditorAdapter & {
    view: EditorView;
    configure(next: Pick<typeof options, "readOnly" | "wrap" | "label">): void;
  };
}

function inputSettings({
  readOnly,
  wrap,
  label,
}: {
  readOnly: boolean;
  wrap: boolean;
  label: string;
}) {
  return [
    EditorState.readOnly.of(readOnly),
    EditorView.editable.of(!readOnly),
    EditorView.contentAttributes.of({ "aria-label": label, tabindex: "0" }),
    ...(wrap ? [EditorView.lineWrapping] : []),
  ];
}
