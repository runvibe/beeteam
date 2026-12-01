import {
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { t } from "@/i18n";
import type { Camera } from "../board-grid/free-geometry";
import type { TextSession } from "./use-board-texts";
import type { TextController } from "./save-controller";
import { type TextSummary, type TextFrame } from "./types";
import { TextToolbar } from "./text-toolbar";
const colors: Record<string, string> = {
  default: "var(--text-primary, currentColor)",
  muted: "var(--text-muted, #888)",
  accent: "var(--accent, #a87836)",
  red: "#d85757",
  amber: "#bd8b22",
  green: "#47966c",
  blue: "#588fc9",
};
function TextItemView({
  text,
  session,
  selected,
  select,
  camera,
  readOnly,
  statuses,
  refresh,
  onFrame,
}: {
  text: TextSummary;
  session: TextSession;
  selected: boolean;
  select: () => void;
  camera: Camera;
  readOnly: boolean;
  statuses: Map<string, string>;
  refresh: () => void;
  onFrame?: (id: string, frame: TextFrame | undefined) => void;
}) {
  const controller = session.find(text.id);
  const [loaded, setLoaded] = useState<TextController | undefined>(controller);
  const [error, setError] = useState(false);
  const [draft, putDraft] = useState<TextFrame>();
  function setDraft(frame: TextFrame | undefined) {
    putDraft(frame);
    onFrame?.(text.id, frame);
  }
  const [editing, setEditing] = useState(
    selected && !controller?.snapshot().base,
  );
  const editor = useRef<HTMLTextAreaElement>(null);
  const typed = useRef(false);
  const c = controller ?? loaded;
  const s = c?.snapshot();
  const buffer = s?.buffer;
  const f = draft ?? buffer?.frame ?? text.frame;
  const style = buffer?.style ?? text.style;
  const dragging = useRef<{
    start: TextFrame;
    x: number;
    y: number;
    resize: boolean;
    pointer: number;
    target: HTMLElement;
    controller: Promise<TextController>;
  } | null>(null);
  useEffect(() => {
    if (selected && !c) {
      let active = true;
      void session
        .open(text.id)
        .then((c) => {
          if (active) setLoaded(c);
        })
        .catch(() => setError(true));
      return () => {
        active = false;
      };
    }
  }, [selected, c, session, text.id]);
  useEffect(() => {
    if (!selected && editing) {
      setEditing(false);
      void c?.finish();
    }
  }, [selected]);
  useEffect(() => {
    if (editing) editor.current?.focus();
  }, [editing]);
  useEffect(() => {
    if (!selected) {
      setEditing(false);
      void c?.finish();
    }
  }, [selected, c]);
  useEffect(() => {
    if (selected && s?.selectionEpoch && c) {
      setEditing(true);
      requestAnimationFrame(() => {
        editor.current?.focus();
        editor.current?.setSelectionRange(...c.selection);
      });
    }
  }, [s?.selectionEpoch, selected, c]);
  function begin(e: PointerEvent, resize = false) {
    if (readOnly || c?.hasPending() || s?.phase === "conflict") return;
    e.preventDefault();
    e.stopPropagation();
    select();
    session.history.close();
    dragging.current = {
      start: { ...f },
      x: e.clientX,
      y: e.clientY,
      resize,
      pointer: e.pointerId,
      target: e.currentTarget as HTMLElement,
      controller: c
        ? Promise.resolve(c)
        : session.open(text.id).then((value) => {
            setLoaded(value);
            return value;
          }),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraft({ ...f });
  }
  function move(e: PointerEvent) {
    const d = dragging.current;
    if (!d) return;
    const snap = (n: number) => Math.round(n / 12) * 12;
    const dx = (e.clientX - d.x) / camera.scale,
      dy = (e.clientY - d.y) / camera.scale;
    setDraft(
      d.resize
        ? {
            ...d.start,
            w: Math.max(120, Math.min(2400, snap(d.start.w + dx))),
            h: Math.max(48, Math.min(1992, snap(d.start.h + dy))),
          }
        : {
            ...d.start,
            x: Math.max(-999996, Math.min(999996, snap(d.start.x + dx))),
            y: Math.max(-999996, Math.min(999996, snap(d.start.y + dy))),
          },
    );
  }
  function finish(cancel = false) {
    if (!dragging.current) return;
    const gesture = dragging.current;
    const frame = draft;
    if (!cancel && frame)
      void gesture.controller
        .then((controller) =>
          session.edit(controller, { ...controller.snapshot().buffer, frame }),
        )
        .catch(() => setError(true));
    dragging.current = null;
    setDraft(undefined);
  }
  const css: CSSProperties = {
    left: f.x,
    top: f.y,
    width: f.w,
    height: f.h,
    zIndex: dragging.current ? 2147483647 : f.z,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    textAlign: style.align,
    color: colors[style.color],
  };
  const light = f.w * camera.scale < 72 && !selected;
  return (
    <li
      data-board-text
      data-text-id={text.id}
      className={`board-text ${selected ? "is-selected" : ""}`}
      style={css}
      tabIndex={0}
      aria-label={t("boardText.item")}
      onClick={(e) => {
        e.stopPropagation();
        select();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!readOnly) {
          select();
          setEditing(true);
        }
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || c?.isComposing()) {
          e.stopPropagation();
          return;
        }
        if (e.key === "Escape") {
          if (dragging.current) finish(true);
          else {
            setEditing(false);
            void c?.finish();
          }
          session.history.close();
          e.stopPropagation();
        }
        if (e.key === "Enter" && e.target === e.currentTarget && !readOnly) {
          e.preventDefault();
          select();
          setEditing(true);
        }
      }}
    >
      {!light && (
        <button
          className="board-text-handle"
          aria-label={t("boardText.move")}
          disabled={readOnly}
          onPointerDown={(e) => begin(e)}
          onPointerMove={move}
          onPointerUp={() => finish()}
          onPointerCancel={() => finish(true)}
          onKeyDown={(e) => {
            if (
              c &&
              ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
                e.key,
              )
            ) {
              e.preventDefault();
              e.stopPropagation();
              const dx =
                  e.key === "ArrowLeft" ? -12 : e.key === "ArrowRight" ? 12 : 0,
                dy = e.key === "ArrowUp" ? -12 : e.key === "ArrowDown" ? 12 : 0;
              session.edit(c, {
                ...c.snapshot().buffer,
                frame: {
                  ...f,
                  x: Math.max(-999996, Math.min(999996, f.x + dx)),
                  y: Math.max(-999996, Math.min(999996, f.y + dy)),
                },
              });
            }
          }}
        >
          <span aria-hidden>⋮⋮</span>
        </button>
      )}
      {editing && c && !readOnly ? (
        <textarea
          ref={editor}
          data-text-editor
          value={buffer!.content}
          aria-label={t("boardText.content")}
          spellCheck
          readOnly={
            c.locked() || session.history.busy || session.history.blocked
          }
          onCompositionStart={() => {
            session.history.close();
            c.composition(true);
          }}
          onCompositionEnd={() => {
            c.composition(false);
            session.history.close();
          }}
          onSelect={(e) => {
            c.selection = [
              e.currentTarget.selectionStart,
              e.currentTarget.selectionEnd,
            ];
            if (!typed.current) session.history.close();
            typed.current = false;
          }}
          onPaste={() => session.history.close()}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || c?.isComposing()) {
              e.stopPropagation();
              return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              setEditing(false);
              session.history.close();
              void c.finish();
              return;
            }
            if (e.key === "Enter") session.history.close();
          }}
          onChange={(e) => {
            typed.current = true;
            const content = e.target.value;
            if (
              new TextEncoder().encode(content).length > 65536 ||
              content.includes("\0")
            ) {
              setError(true);
              return;
            }
            setError(false);
            session.edit(c, { ...c.snapshot().buffer, content }, true, [
              e.target.selectionStart,
              e.target.selectionEnd,
            ]);
          }}
          onBlur={(e) => {
            session.history.close();
            if (
              e.currentTarget
                .closest("[data-board-text]")
                ?.contains(e.relatedTarget)
            )
              void c.flush();
            else void c.finish();
          }}
        />
      ) : (
        <div className="board-text-content">
          {buffer?.content ?? text.preview}
          {!buffer && text.previewTruncated ? "…" : ""}
        </div>
      )}
      {selected && c && !readOnly && (
        <TextToolbar
          controller={c}
          session={session}
          edit={() => setEditing(true)}
          statuses={statuses}
          refresh={refresh}
        />
      )}
      {selected && !readOnly && (
        <button
          className="board-text-resize"
          aria-label={t("boardText.resize")}
          disabled={readOnly}
          onPointerDown={(e) => begin(e, true)}
          onPointerMove={move}
          onPointerUp={() => finish()}
          onPointerCancel={() => finish(true)}
        />
      )}
      {selected && s && (
        <span className="board-text-save" role="status">
          {t(`boardText.${s.phase}`)}
          {!s.durable ? ` · ${t("boardText.notDurable")}` : ""}
        </span>
      )}
      {error && <span role="alert">{t("boardText.textError")}</span>}
    </li>
  );
}

export const TextItem = memo(
  TextItemView,
  (a, b) =>
    !a.selected &&
    !b.selected &&
    a.text === b.text &&
    a.session === b.session &&
    a.selected === b.selected &&
    a.camera.scale === b.camera.scale &&
    a.readOnly === b.readOnly &&
    (a.statuses === b.statuses || (!a.selected && !b.selected)),
);
