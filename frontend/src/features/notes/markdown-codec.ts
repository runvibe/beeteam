import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";

const parser = unified().use(remarkParse).use(remarkGfm);
const parsed = (source: string) => parser.parse(source);
const allowed = new Set([
  "root",
  "heading",
  "paragraph",
  "text",
  "strong",
  "emphasis",
  "delete",
  "inlineCode",
  "code",
  "blockquote",
  "thematicBreak",
  "break",
  "list",
  "listItem",
  "table",
  "tableRow",
  "tableCell",
  "link",
  "image",
]);

export function safeNoteUrl(url: string, image: boolean): string | undefined {
  if (!url || /[\x00-\x20\x7f\\]/.test(url) || url.startsWith("//")) return;
  const protocol = /^[a-z][a-z\d+.-]*:/i.exec(url)?.[0].toLowerCase();
  if (image) {
    if (!/^https?:\/\//i.test(url)) return;
    try {
      return new URL(url).hostname ? url : undefined;
    } catch {
      return;
    }
  }
  if (!protocol || ["http:", "https:", "mailto:"].includes(protocol))
    return url;
}

export function inspectMarkdown(source: string): {
  visualEditable: boolean;
  reasons: string[];
} {
  const reasons = new Set<string>();
  // CommonMark interprets these delimiters as ordinary headings and breaks.
  if (
    /^\uFEFF?(?:---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)|\+\+\+[ \t]*\r?\n(?:[^\n]*\n)*?\+\+\+[ \t]*(?:\r?\n|$))/.test(
      source,
    )
  )
    reasons.add("frontmatter");

  // Scan the original syntax so emphasis or other inline nodes cannot hide a
  // WikiLink. As the parser visits code, skip matches within its source spans.
  const wikiLinks = source.matchAll(/(?<!\\)(?:\\\\)*\[\[[^\]\r\n]+\]\]/g);
  let wiki = wikiLinks.next();
  const walk = (
    node:
      | ReturnType<typeof parsed>
      | ReturnType<typeof parsed>["children"][number]
      | object,
  ) => {
    if (!("type" in node) || typeof node.type !== "string") return;
    if (!allowed.has(node.type)) reasons.add(node.type);
    if (
      !wiki.done &&
      (node.type === "code" || node.type === "inlineCode") &&
      "position" in node
    ) {
      const position = node.position as
        { start: { offset?: number }; end: { offset?: number } } | undefined;
      const start = position?.start.offset;
      const end = position?.end.offset;
      if (
        start !== undefined &&
        end !== undefined &&
        wiki.value.index >= start
      ) {
        while (!wiki.done && wiki.value.index < end) wiki = wikiLinks.next();
      }
    }
    if (node.type === "code" && "meta" in node && node.meta)
      reasons.add("codeMetadata");
    if (
      (node.type === "link" || node.type === "image") &&
      "url" in node &&
      typeof node.url === "string" &&
      !safeNoteUrl(node.url, node.type === "image")
    )
      reasons.add("unsafeUrl");
    if (
      node.type === "text" &&
      "value" in node &&
      typeof node.value === "string" &&
      /(?:^|\n)\s*(?:[:]{2,}|\$\$|\+{3}|-{3}.*\n\w[\w-]*:)|(?:^|\s):[\w-]+\[|\[\^[^\]]+\]/m.test(
        node.value,
      )
    )
      reasons.add("extension");
    if ("children" in node && Array.isArray(node.children))
      node.children.forEach(walk);
  };
  walk(parsed(source));
  if (!wiki.done) reasons.add("wikiLink");
  return { visualEditable: reasons.size === 0, reasons: [...reasons] };
}

/** Compare content and Markdown structure after editor normalization. */
export function markdownStructure(source: string) {
  return JSON.stringify(parsed(source), (key, value: unknown) => {
    if (key === "position" || key === "spread") return undefined;
    return value;
  });
}
