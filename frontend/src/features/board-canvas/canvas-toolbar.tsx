import { t } from "@/i18n";
import type { CanvasTool } from "./tool-controller";
import type { ObjectSummary } from "./types";
export function CanvasToolbar({
  tool,
  shape,
  selected,
  objects,
  readOnly,
  busy,
  pendingDirection,
  undo,
  redo,
  choose,
  setShape,
  createCenter,
  select,
  travel,
}: {
  tool: CanvasTool;
  shape: string;
  selected: string;
  objects: ObjectSummary[];
  readOnly: boolean;
  busy: boolean;
  pendingDirection?: boolean;
  undo: boolean;
  redo: boolean;
  choose: (t: CanvasTool) => void;
  setShape: (s: "rectangle" | "ellipse" | "diamond") => void;
  createCenter: (t: CanvasTool) => void;
  select: (id: string) => void;
  travel: (redo?: boolean) => void;
}) {
  return (
    <>
      <div
        className="canvas-tools"
        role="toolbar"
        aria-label={t("canvas.tools")}
      >
        {(
          [
            "select",
            "pan",
            "text",
            "pen",
            "shape",
            "arrow",
            "connector",
            "image",
          ] as CanvasTool[]
        ).map((value) => (
          <button
            key={value}
            disabled={
              (readOnly && !["select", "pan"].includes(value)) ||
              busy ||
              pendingDirection !== undefined
            }
            aria-pressed={tool === value}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !["select", "pan", "image"].includes(value)
              ) {
                e.preventDefault();
                createCenter(value);
              }
            }}
            onClick={() => choose(value)}
          >
            {t(`canvas.${value}`)}
          </button>
        ))}
      </div>
      {tool === "shape" && (
        <select
          aria-label={t("canvas.shape")}
          value={shape}
          onChange={(e) =>
            setShape(e.target.value as "rectangle" | "ellipse" | "diamond")
          }
        >
          {["rectangle", "ellipse", "diamond"].map((v) => (
            <option key={v} value={v}>
              {t(`canvas.${v}`)}
            </option>
          ))}
        </select>
      )}
      <button
        disabled={readOnly || busy || !undo || pendingDirection === true}
        onClick={() => travel()}
      >
        {t("boardText.undo")}
      </button>
      <button
        disabled={readOnly || busy || !redo || pendingDirection === false}
        onClick={() => travel(true)}
      >
        {t("boardText.redo")}
      </button>
      <select
        aria-label={t("canvas.objects")}
        value={objects.some((o) => o.id === selected) ? selected : ""}
        onChange={(e) => select(e.target.value)}
      >
        <option value="">{t("canvas.objects")}</option>
        {objects.map((o, i) => (
          <option key={o.id} value={o.id}>
            {t(`canvas.${o.kind}`)} {i + 1}
            {o.kind === "image" ? ` · ${o.geometry.alt}` : ""}
          </option>
        ))}
      </select>
    </>
  );
}
