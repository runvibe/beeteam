import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  editorViewOptionsCtx,
  parserCtx,
  rootCtx,
  serializerCtx,
} from "@milkdown/kit/core";
import {
  commonmark,
  insertImageInputRule,
  updateCodeBlockLanguageCommand,
} from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { history } from "@milkdown/kit/plugin/history";
import { getMarkdown, replaceAll } from "@milkdown/kit/utils";
import { Slice } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { t as tr } from "@/i18n";
import { inspectMarkdown, markdownStructure } from "./markdown-codec";
import { sanitizeNotePaste } from "./note-paste";
import {
  checklistControls,
  checklistInput,
  safeVisualContent,
} from "./visual-commands";

export type NoteEditorChange = { userEdit: boolean; composing: boolean };
export interface NoteEditorAdapter {
  load(source: string): void;
  getMarkdown(): string;
  focus(): void;
  destroy(): Promise<void> | void;
}

export type VisualOptions = {
  readOnly?: boolean | (() => boolean);
  checklistLabel?: (checked: boolean) => string;
  label?: string;
  onComposition?: (active: boolean) => void;
  onSelection?: (view: EditorView) => void;
  onKeyDown?: (view: EditorView, event: KeyboardEvent) => boolean;
  onPasteSimplified?: () => void;
};

export async function createVisualAdapter(
  root: HTMLElement,
  initial: string,
  onChange: (markdown: string, change: NoteEditorChange) => void,
  options: VisualOptions,
) {
  let source = initial;
  let loading = true;
  let editable = inspectMarkdown(initial).visualEditable;
  let composing = false;
  let dispatchDepth = 0;
  const isReadOnly = () =>
    typeof options.readOnly === "function"
      ? options.readOnly()
      : options.readOnly;
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, editable ? initial : "");
      ctx.set(editorViewOptionsCtx, {
        attributes: {
          "aria-label": options.label ?? tr("notes.visualEditor"),
          "aria-multiline": "true",
        },
        editable: () => editable && !isReadOnly(),
        dispatchTransaction(transaction) {
          const previous = this.state.doc;
          dispatchDepth++;
          try {
            this.updateState(this.state.apply(transaction));
          } finally {
            dispatchDepth--;
          }
          if (dispatchDepth > 0) return;
          if (!loading && editable && !this.state.doc.eq(previous)) {
            source = ctx.get(serializerCtx)(this.state.doc);
            onChange(source, { userEdit: true, composing });
          }
          options.onSelection?.(this);
        },
        handleDOMEvents: {
          compositionstart() {
            composing = true;
            options.onComposition?.(true);
            return false;
          },
          compositionend() {
            composing = false;
            options.onComposition?.(false);
            return false;
          },
        },
        handleKeyDown: options.onKeyDown,
        handleClick(_view, _position, event) {
          if ((event.target as HTMLElement | null)?.closest("a")) {
            event.preventDefault();
          }
          return false;
        },
        transformPastedHTML(html) {
          const clean = sanitizeNotePaste(html);
          if (clean.simplified) options.onPasteSimplified?.();
          return clean.html;
        },
        handlePaste(view, event) {
          if (view.state.selection.$from.parent.type.spec.code) return false;
          const text = event.clipboardData?.getData("text/plain");
          if (!text || event.clipboardData?.getData("text/html")) return false;
          if (!inspectMarkdown(text).visualEditable) {
            options.onPasteSimplified?.();
            return false;
          }
          try {
            const parsed = ctx.get(parserCtx)(text);
            if (
              !parsed ||
              markdownStructure(text) !==
                markdownStructure(ctx.get(serializerCtx)(parsed))
            ) {
              options.onPasteSimplified?.();
              return false;
            }
            view.dispatch(
              view.state.tr
                .replaceSelection(Slice.maxOpen(parsed.content, false))
                .scrollIntoView(),
            );
            return true;
          } catch {
            options.onPasteSimplified?.();
            return false;
          }
        },
      });
    })
    .use(commonmark.filter((plugin) => plugin !== insertImageInputRule))
    .use(updateCodeBlockLanguageCommand)
    .use(checklistInput)
    .use(gfm)
    .use(
      checklistControls(
        options.checklistLabel ??
          ((checked) => tr(checked ? "notes.uncheckItem" : "notes.checkItem")),
      ),
    )
    .use(safeVisualContent)
    .use(history)
    .create();
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  const checkRoundTrip = (value: string) =>
    markdownStructure(value) ===
    markdownStructure(editor.action(getMarkdown()));
  if (editable && !checkRoundTrip(initial)) {
    editable = false;
    view.setProps({ editable: () => false });
  }
  loading = false;
  return {
    editor,
    view,
    get visualEditable() {
      return editable;
    },
    load(value: string) {
      if (value === source) return;
      loading = true;
      try {
        source = value;
        editable = inspectMarkdown(value).visualEditable;
        editor.action(replaceAll(editable ? value : "", true));
        editable &&= checkRoundTrip(value);
        view.setProps({ editable: () => editable && !isReadOnly() });
      } finally {
        loading = false;
      }
    },
    getMarkdown: () => source,
    configure(label: string) {
      view.setProps({
        editable: () => editable && !isReadOnly(),
        attributes: { "aria-label": label, "aria-multiline": "true" },
      });
    },
    focus: () => view.focus(),
    destroy: async () => {
      await editor.destroy();
    },
  } satisfies NoteEditorAdapter & {
    editor: Editor;
    view: EditorView;
    visualEditable: boolean;
    configure(label: string): void;
  };
}

export type VisualAdapter = Awaited<ReturnType<typeof createVisualAdapter>>;
