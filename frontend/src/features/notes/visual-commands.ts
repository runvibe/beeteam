import type { Editor } from "@milkdown/kit/core";
import { editorViewCtx } from "@milkdown/kit/core";
import {
  createCodeBlockCommand,
  insertHrCommand,
  insertImageCommand,
  liftListItemCommand,
  sinkListItemCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleStrongCommand,
  turnIntoTextCommand,
  updateCodeBlockLanguageCommand,
  wrapInBlockquoteCommand,
  wrapInBulletListCommand,
  wrapInHeadingCommand,
  wrapInOrderedListCommand,
} from "@milkdown/kit/preset/commonmark";
import {
  addColAfterCommand,
  addRowAfterCommand,
  insertTableCommand,
  toggleStrikethroughCommand,
} from "@milkdown/kit/preset/gfm";
import { redo, redoDepth, undo, undoDepth } from "@milkdown/kit/prose/history";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import {
  TextSelection,
  Plugin,
  type EditorState,
} from "@milkdown/kit/prose/state";
import {
  addColumnAfter,
  addRowAfter,
  cellAround,
  deleteColumn,
  deleteRow,
  deleteTable,
  TableMap,
  tableNodeTypes,
} from "@milkdown/kit/prose/tables";
import {
  Decoration,
  DecorationSet,
  type EditorView,
} from "@milkdown/kit/prose/view";
import { $inputRule, $prose, callCommand } from "@milkdown/kit/utils";
import { safeNoteUrl } from "./markdown-codec";

export const formats = [
  "paragraph",
  "heading1",
  "heading2",
  "heading3",
  "heading4",
  "heading5",
  "heading6",
  "bullet",
  "ordered",
  "checklist",
  "quote",
  "codeBlock",
  "divider",
  "table",
] as const;
export type BlockFormat = (typeof formats)[number];
type MarkFormat = "bold" | "italic" | "strike" | "inlineCode";
type TableAction =
  | "addRow"
  | "removeRow"
  | "addColumn"
  | "removeColumn"
  | "removeTable"
  | "alignLeft"
  | "alignCenter"
  | "alignRight";
export type VisualAction =
  | BlockFormat
  | MarkFormat
  | TableAction
  | "indent"
  | "outdent"
  | "undo"
  | "redo";
const cellAlignments = {
  alignLeft: "left",
  alignCenter: "center",
  alignRight: "right",
} as const;

export function runVisualAction(editor: Editor, action: VisualAction) {
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  const dispatch = (transaction: Parameters<EditorView["dispatch"]>[0]) =>
    view.dispatch(transaction);
  const exec = <K extends Parameters<typeof callCommand>[0]>(command: K) =>
    editor.action(callCommand(command));
  if (action.startsWith("heading"))
    return editor.action(
      callCommand(wrapInHeadingCommand.key, Number(action.slice(-1))),
    );
  switch (action) {
    case "paragraph":
      return exec(turnIntoTextCommand.key);
    case "bullet":
      return exec(wrapInBulletListCommand.key);
    case "ordered":
      return exec(wrapInOrderedListCommand.key);
    case "checklist":
      return insertChecklist(view);
    case "quote":
      return exec(wrapInBlockquoteCommand.key);
    case "codeBlock":
      return exec(createCodeBlockCommand.key);
    case "divider":
      return exec(insertHrCommand.key);
    case "table":
      return editor.action(
        callCommand(insertTableCommand.key, { row: 3, col: 3 }),
      );
    case "bold":
      return exec(toggleStrongCommand.key);
    case "italic":
      return exec(toggleEmphasisCommand.key);
    case "strike":
      return exec(toggleStrikethroughCommand.key);
    case "inlineCode":
      return exec(toggleInlineCodeCommand.key);
    case "indent":
      return exec(sinkListItemCommand.key);
    case "outdent":
      return exec(liftListItemCommand.key);
    case "undo":
      return undo(view.state, dispatch);
    case "redo":
      return redo(view.state, dispatch);
    case "addRow":
      return exec(addRowAfterCommand.key) || addRowAfter(view.state, dispatch);
    case "removeRow":
      return deleteRow(view.state, dispatch);
    case "addColumn":
      return (
        exec(addColAfterCommand.key) || addColumnAfter(view.state, dispatch)
      );
    case "removeColumn":
      return deleteColumn(view.state, dispatch);
    case "removeTable":
      return deleteTable(view.state, dispatch);
    case "alignLeft":
    case "alignCenter":
    case "alignRight":
      return alignColumn(view, cellAlignments[action]);
    default:
      return false;
  }
}

function alignColumn(view: EditorView, alignment: "left" | "center" | "right") {
  const cell = cellAround(view.state.selection.$from);
  if (!cell) return false;
  const table = cell.node(-1);
  if (table.type !== tableNodeTypes(view.state.schema).table) return false;
  const start = cell.start(-1);
  const map = TableMap.get(table);
  const column = map.colCount(cell.pos - start);
  const positions = map.cellsInRect({
    left: column,
    right: column + 1,
    top: 0,
    bottom: map.height,
  });
  const transaction = view.state.tr;
  for (const position of positions) {
    const node = table.nodeAt(position);
    if (node)
      transaction.setNodeMarkup(start + position, undefined, {
        ...node.attrs,
        alignment,
      });
  }
  view.dispatch(transaction);
  return true;
}

export function linkVisual(view: EditorView, url: string) {
  const { state } = view;
  const link = state.schema.marks.link;
  const { from, to } = state.selection;
  if (!link || !safeNoteUrl(url, false)) return false;
  const mark = link.create({ href: url });
  const tr = state.tr;
  if (from === to) {
    const { $from } = state.selection;
    const existing = [$from.nodeAfter, $from.nodeBefore].find(
      (node) => node?.isText && link.isInSet(node.marks),
    );
    if (existing) {
      const start =
        $from.start() + $from.parent.childBefore($from.parentOffset).offset;
      tr.removeMark(start, start + existing.nodeSize, link).addMark(
        start,
        start + existing.nodeSize,
        mark,
      );
    } else {
      tr.replaceSelectionWith(state.schema.text(url, [mark]), false);
    }
  } else {
    tr.removeMark(from, to, link).addMark(from, to, mark);
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

export function imageVisual(editor: Editor, url: string, alt: string) {
  return (
    !!safeNoteUrl(url, true) &&
    editor.action(callCommand(insertImageCommand.key, { src: url, alt }))
  );
}

export function languageVisual(editor: Editor, language: string) {
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  const { $from } = view.state.selection;
  return (
    $from.parent.type.name === "code_block" &&
    /^[\w+.-]{0,48}$/.test(language) &&
    editor.action(
      callCommand(updateCodeBlockLanguageCommand.key, {
        pos: $from.before(),
        language,
      }),
    )
  );
}

export function visualContext(view: EditorView) {
  const { selection } = view.state;
  const { $from, $to } = selection;
  const parent = $from.parent;
  const before =
    parent.type.name === "paragraph" && $from.parentOffset <= 64
      ? parent.textBetween(0, $from.parentOffset)
      : "";
  const slash =
    selection.empty &&
    parent.type.name === "paragraph" &&
    $from.parentOffset === parent.content.size &&
    /^\/[^/\n]*$/.test(before)
      ? { from: $from.start(), to: $from.pos, query: before.slice(1) }
      : null;
  const link = view.state.schema.marks.link;
  const mark = link?.isInSet($from.marks());
  return {
    selected:
      !selection.empty &&
      $from.parent.inlineContent &&
      $to.parent.inlineContent &&
      !parent.type.spec.code,
    table: !!cellAround($from),
    listItem: listItemDepth($from) > 0,
    code:
      parent.type.name === "code_block"
        ? String(parent.attrs.language ?? "")
        : null,
    link: typeof mark?.attrs.href === "string" ? mark.attrs.href : "",
    slash,
    undo: undoDepth(view.state) > 0,
    redo: redoDepth(view.state) > 0,
  };
}

function listItemDepth(pos: EditorState["selection"]["$from"]) {
  for (let depth = pos.depth; depth > 0; depth--)
    if (pos.node(depth).type.name === "list_item") return depth;
  return -1;
}

function checklistTransaction(
  state: EditorState,
  from: number,
  to: number,
  checked: boolean,
  toggle = false,
) {
  const $from = state.doc.resolve(from);
  const depth = listItemDepth($from);
  const transaction = state.tr.delete(from, to);
  if (depth > 0) {
    const item = $from.node(depth);
    return transaction.setNodeMarkup($from.before(depth), undefined, {
      ...item.attrs,
      checked: toggle && item.attrs.checked != null ? null : checked,
    });
  }
  if (
    $from.parent.type.name !== "paragraph" ||
    state.doc.resolve(to).parent !== $from.parent
  )
    return null;
  const {
    paragraph,
    list_item: listItem,
    bullet_list: list,
  } = state.schema.nodes;
  const text = transaction.doc.resolve(from).parent.content;
  const position = $from.before();
  const replacement = list.create(
    null,
    listItem.create({ checked, spread: false }, paragraph.create(null, text)),
  );
  transaction.replaceWith(
    position,
    transaction.doc.resolve(from).after(),
    replacement,
  );
  return transaction.setSelection(
    TextSelection.near(transaction.doc.resolve(position + 3)),
  );
}

function insertChecklist(view: EditorView) {
  const transaction = checklistTransaction(
    view.state,
    view.state.selection.from,
    view.state.selection.from,
    false,
    true,
  );
  if (!transaction) return false;
  view.dispatch(transaction.scrollIntoView());
  return true;
}

export const checklistInput = $inputRule(
  () =>
    new InputRule(/^\[([ xX])\]\s$/, (state, match, from, to) =>
      checklistTransaction(state, from, to, match[1].toLowerCase() === "x"),
    ),
);

export function checklistControls(label: (checked: boolean) => string) {
  return $prose(
    () =>
      new Plugin({
        props: {
          decorations(state) {
            const widgets: Decoration[] = [];
            state.doc.descendants((node, position) => {
              if (node.type.name !== "list_item" || node.attrs.checked == null)
                return;
              widgets.push(
                Decoration.widget(
                  position + 2,
                  (view, getPosition) => {
                    const input = document.createElement("input");
                    input.type = "checkbox";
                    input.checked = node.attrs.checked;
                    input.disabled = !view.editable;
                    input.className = "note-check";
                    input.setAttribute("aria-label", label(input.checked));
                    input.addEventListener("change", () => {
                      const widgetPosition = getPosition();
                      if (widgetPosition === undefined || !view.editable)
                        return;
                      const itemPosition = widgetPosition - 2;
                      const item = view.state.doc.nodeAt(itemPosition);
                      if (!item || item.type.name !== "list_item") return;
                      view.dispatch(
                        view.state.tr.setNodeMarkup(itemPosition, undefined, {
                          ...item.attrs,
                          checked: input.checked,
                        }),
                      );
                    });
                    return input;
                  },
                  { side: -1, stopEvent: () => true },
                ),
              );
            });
            return DecorationSet.create(state.doc, widgets);
          },
        },
      }),
  );
}

export const safeVisualContent = $prose(
  () =>
    new Plugin({
      filterTransaction(transaction) {
        if (!transaction.docChanged) return true;
        let safe = true;
        transaction.doc.descendants((node) => {
          if (
            node.type.name === "html" ||
            (node.type.name === "image" &&
              !safeNoteUrl(node.attrs.src, true)) ||
            node.marks.some(
              (mark) =>
                mark.type.name === "link" &&
                !safeNoteUrl(mark.attrs.href, false),
            )
          )
            safe = false;
          return safe;
        });
        return safe;
      },
    }),
);
