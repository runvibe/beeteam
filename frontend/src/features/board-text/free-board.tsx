import {
  useEffect,
  useState,
  type ComponentProps,
  type KeyboardEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useApi } from "@/api/context";
import { useApiCompatibility } from "@/api/compatibility";
import type { BoardTextsApi } from "@/api/board-texts";
import { t } from "@/i18n";
import { FreeCanvas } from "../board-grid/free-canvas";
import { useBoardTexts } from "./use-board-texts";
import { TextItem } from "./text-item";
import "./board-text.css";
import { DrawingCanvas } from "../board-canvas/drawing-canvas";
type Props = ComponentProps<typeof FreeCanvas> & {
  boardId: string;
  readOnly: boolean;
};
export function FreeBoard(props: Props) {
  const api = useApi();
  const compatibility = useApiCompatibility();
  return api.boardTexts && compatibility.supports("boards.free-text") ? (
    <TextFreeBoard {...props} api={api.boardTexts} />
  ) : (
    <FreeCanvas {...props} />
  );
}
function TextFreeBoard({
  api,
  boardId,
  readOnly: boardReadOnly,
  ...props
}: Props & { api: BoardTextsApi }) {
  const { converted, session, texts, complete, error, reload } = useBoardTexts(
    api,
    boardId,
    boardReadOnly,
  );
  const fullApi = useApi();
  const compatibility = useApiCompatibility();
  const Canvas: typeof DrawingCanvas =
    fullApi.boardObjects && compatibility.supports("boards.free-drawing")
      ? DrawingCanvas
      : FreeCanvas;
  const readOnly = boardReadOnly || session.lease.status !== "owner";
  const [liveFrames, setLiveFrames] = useState<
    Record<string, import("./types").TextFrame>
  >({});
  const [selected, setSelected] = useState("");
  const [placing, setPlacing] = useState(false);
  const client = useQueryClient();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    for (const text of converted) {
      if (text.convertedNoteId && !props.layout.cards[text.convertedNoteId])
        props.act({
          type: "placeConvertedNote",
          id: text.convertedNoteId,
          frame: {
            ...text.frame,
            w: Math.max(240, text.frame.w),
            h: Math.max(180, text.frame.h),
          },
        });
    }
    for (const c of session.controllers.values()) {
      const receipt = c.snapshot().receipt;
      if (!receipt || receipt.note.deletedAt) continue;
      if (!props.layout.cards[receipt.note.id])
        props.act({
          type: "placeConvertedNote",
          id: receipt.note.id,
          frame: receipt.suggestedFrame,
        });
      if (props.layout.cards[receipt.note.id]) void c.acknowledgePlacement();
    }
  }, [session.version, props.layout, props.act, converted]);
  const refresh = () => {
    void reload();
    void client.invalidateQueries({ queryKey: ["board-cards", boardId] });
  };
  const travel = async (redo = false) => {
    const command = (
      redo ? session.history.redoStack : session.history.undoStack
    ).at(-1);
    const pending = session.history.travel(redo);
    session.emit();
    await pending;
    if (!session.history.error && command)
      setSelected(command.controller.draftId);
    session.emit();
    if (session.history.error) setNotice(t("boardText.historyConflict"));
    refresh();
  };
  function key(e: KeyboardEvent) {
    if (readOnly || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    if (
      target.closest("input,select") ||
      target.closest("textarea:not([data-text-editor])")
    )
      return;
    if ((e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      e.stopPropagation();
      void travel(e.key.toLowerCase() === "y" || e.shiftKey);
    } else if (e.key === "Escape") {
      setPlacing(false);
      session.history.close();
    }
  }
  return (
    <>
      <Canvas
        {...props}
        boardId={boardId}
        api={fullApi.boardObjects!}
        textSession={session}
        textTargets={[...texts, ...converted].map((text) =>
          liveFrames[text.id] ? { ...text, frame: liveFrames[text.id] } : text,
        )}
        deselectText={() => setSelected("")}
        readOnly={boardReadOnly}
        texts={{
          complete,
          frames: texts.map((t) => t.frame),
          placing,
          create: (x, y) => {
            if (readOnly) return;
            session.flush();
            const snap = (n: number) =>
              Math.max(-999996, Math.min(999996, Math.round(n / 12) * 12));
            const top = Math.max(
              0,
              ...texts.map((t) => t.frame.z),
              ...Object.values(props.layout.cards).map((c) => c.z),
            );
            const c = session.create({
              x: snap(x),
              y: snap(y),
              w: 336,
              h: 144,
              z: Math.min(Number.MAX_SAFE_INTEGER, top + 1),
            });
            setSelected(c.draftId);
            setPlacing(false);
          },
          key,
          controls: (center) => (
            <>
              <button
                disabled={readOnly}
                aria-pressed={placing}
                onClick={() => setPlacing(!placing)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    center();
                  }
                }}
              >
                {t("boardText.add")}
              </button>
              <button
                disabled={
                  readOnly ||
                  !session.history.undoStack.length ||
                  session.history.busy
                }
                onClick={() => void travel()}
              >
                {t("boardText.undo")}
              </button>
              <button
                disabled={
                  readOnly ||
                  !session.history.redoStack.length ||
                  session.history.busy
                }
                onClick={() => void travel(true)}
              >
                {t("boardText.redo")}
              </button>
            </>
          ),
          render: (camera) =>
            texts
              .filter((text) => {
                if (
                  selected === text.id ||
                  selected === session.find(text.id)?.draftId
                )
                  return true;
                const f = text.frame;
                return (
                  f.x * camera.scale + camera.x + f.w * camera.scale >= -300 &&
                  f.y * camera.scale + camera.y + f.h * camera.scale >= -300 &&
                  f.x * camera.scale + camera.x < window.innerWidth + 300 &&
                  f.y * camera.scale + camera.y < window.innerHeight + 300
                );
              })
              .map((text) => (
                <TextItem
                  key={session.find(text.id)?.draftId ?? text.id}
                  text={text}
                  onFrame={(id, frame) =>
                    setLiveFrames((old) => {
                      const next = { ...old };
                      if (frame) next[id] = frame;
                      else delete next[id];
                      return next;
                    })
                  }
                  session={session}
                  selected={
                    selected === text.id ||
                    selected === session.find(text.id)?.draftId
                  }
                  select={() => {
                    session.history.close();
                    setSelected(text.id);
                  }}
                  camera={camera}
                  readOnly={readOnly}
                  statuses={props.statuses}
                  refresh={refresh}
                />
              )),
        }}
      />
      {!boardReadOnly && session.lease.status !== "owner" && (
        <p role="status">
          {t(
            session.lease.status === "other"
              ? "boardText.otherTab"
              : session.lease.status === "checking"
                ? "boardText.ownershipChecking"
                : "boardText.ownershipUnavailable",
          )}
        </p>
      )}
      {!props.enabled && !readOnly && (
        <p className="small-note">{t("boardText.filters")}</p>
      )}
      {(notice || error) && (
        <p role="alert">
          {notice || t("boardText.loadError")}{" "}
          <button
            onClick={() => {
              setNotice("");
              void reload();
            }}
          >
            {t("common.tryAgain")}
          </button>
        </p>
      )}
    </>
  );
}
