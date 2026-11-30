import DOMPurify from "dompurify";
import { safeNoteUrl } from "./markdown-codec";

const tags = [
  "a",
  "b",
  "blockquote",
  "br",
  "code",
  "del",
  "div",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "span",
  "strong",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "ul",
];
const attrs = ["href", "title", "src", "alt", "start"];

export function sanitizeNotePaste(html: string) {
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: tags,
    ALLOWED_ATTR: attrs,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: [
      "template",
      "script",
      "style",
      "svg",
      "math",
      "iframe",
      "object",
    ],
    FORBID_CONTENTS: ["template", "script", "style", "svg", "math"],
    RETURN_DOM_FRAGMENT: true,
  });
  let simplified = DOMPurify.removed.length > 0;
  for (const anchor of Array.from(fragment.querySelectorAll("a[href]"))) {
    if (!safeNoteUrl(anchor.getAttribute("href") ?? "", false)) {
      anchor.removeAttribute("href");
      simplified = true;
    }
  }
  for (const image of Array.from(fragment.querySelectorAll("img"))) {
    if (!safeNoteUrl(image.getAttribute("src") ?? "", true)) {
      image.replaceWith(image.getAttribute("alt") ?? "");
      simplified = true;
    }
  }
  const container = document.createElement("div");
  container.append(fragment);
  return { html: container.innerHTML, simplified };
}
