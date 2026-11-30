import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { safeNoteUrl } from "./markdown-codec";

export function NotePreview({ value }: { value: string }) {
  return (
    <div className="note-prose note-preview">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        urlTransform={(url, prop) => safeNoteUrl(url, prop === "src") ?? ""}
        components={{
          table: ({ node: _node, ...props }) => (
            <div className="tableWrapper">
              <table {...props} />
            </div>
          ),
          a: ({ node: _node, href, children, ...props }) =>
            href ? (
              <a
                {...props}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          img: ({ node: _node, src, alt }) =>
            src ? (
              <img
                src={src}
                alt={alt}
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span>{alt}</span>
            ),
        }}
      >
        {value}
      </ReactMarkdown>
    </div>
  );
}
