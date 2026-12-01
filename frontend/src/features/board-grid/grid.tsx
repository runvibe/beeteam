import { useAutoAnimation } from "./auto-animation";
import { GridCard } from "./grid-card";
import { FreeBoard } from "../board-text/free-board";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/api/context";
import type { Filters, Status } from "@/api/types";
import { t, useLocale } from "@/i18n";
import { useUrlState } from "@/routing/query";
import { CreateMenu } from "@/components/create-menu";
import { columns, STEP, GAP } from "./layout";
import { type Preferences, type Operation } from "./order";
import {
  type Collection,
  type Kind,
  entity,
  enumeration,
  matches,
} from "./data";
import { layoutForColumns, narrowLargeIds } from "./preference-layout";
import { preview, project } from "./layout-engine";
import { useGesture } from "./gesture";
import "./grid.css";

const scrollAnchors = new Map<string, { id: string; offset: number }>();
export function BoardGrid({
  boardId,
  filters,
  kind,
  readOnly,
  value,
  act,
  clear,
  ready,
  onStatusesChange,
}: {
  boardId: string;
  filters: Filters;
  kind: Kind;
  readOnly: boolean;
  value: Preferences;
  act: (op: Operation) => void;
  clear: () => void;
  ready: boolean;
  onStatusesChange?: (statuses: Status[]) => void;
}) {
  useLocale();
  const api = useApi(),
    panel = useRef<HTMLDivElement>(null),
    list = useRef<HTMLUListElement>(null);
  const [status, setStatus] = useUrlState<string>("grid.status", "");
  const [partial, setPartial] = useState<Collection>(),
    [count, setCount] = useState(1),
    [notice, setNotice] = useState("");
  const failed = useRef<ReturnType<typeof enumeration> | null>(null);
  const retryFailedPage = useRef(false);
  const q = useQuery({
    queryKey: ["board-cards", boardId, "grid"],
    retry: false,
    queryFn: async ({ signal }) => {
      const load =
        (retryFailedPage.current && failed.current) ||
        enumeration(api, boardId);
      retryFailedPage.current = false;
      try {
        const v = await load(signal, setPartial);
        failed.current = null;
        return v;
      } catch (err) {
        if (!signal.aborted) failed.current = load;
        throw err;
      }
    },
  });
  const collection = q.data ?? partial;
  const cards = collection?.cards;
  useEffect(() => {
    if (collection?.statuses) onStatusesChange?.(collection.statuses);
  }, [collection?.statuses, onStatusesChange]);
  const ordered = useMemo(() => {
    const byId = new Map((cards ?? []).map((c) => [entity(c).id, c]));
    const known = value.orderedCardIds.flatMap((id) => {
      const c = byId.get(id);
      byId.delete(id);
      return c ? [c] : [];
    });
    const added = [...byId.values()];
    if (value.orderedCardIds.length)
      added.sort(
        (a, b) =>
          Date.parse(entity(a).createdAt) - Date.parse(entity(b).createdAt) ||
          entity(a).id.localeCompare(entity(b).id),
      );
    return [...known, ...added];
  }, [cards, value.orderedCardIds]);
  const free = value.gridMode === "free";
  const [width, setWidth] = useState(0);
  const complete = ready && q.isSuccess && !q.isFetching;
  const activeIds = useMemo(() => ordered.map((c) => entity(c).id), [ordered]);
  const byId = useMemo(
    () => new Map(ordered.map((c) => [entity(c).id, c])),
    [ordered],
  );
  const filtered = !!(
    status ||
    filters.title ||
    filters.executorAgentId ||
    filters.updatedFrom ||
    filters.blocked !== undefined ||
    kind !== "all"
  );
  const enabled = complete && !filtered;
  const base = useMemo(
    () => layoutForColumns(value, activeIds, count),
    [value, activeIds, count],
  );
  const clampedLarge = useMemo(
    () => narrowLargeIds(value, count),
    [value, count],
  );
  const displayed = useMemo(
    () =>
      filtered
        ? project(
            base.filter((c) => matches(byId.get(c.id)!, filters, kind, status)),
            count,
          )
        : base,
    [base, filtered, byId, filters, kind, status, count],
  );
  useEffect(() => {
    if (
      free &&
      complete &&
      width &&
      activeIds.some((id) => !value.freeLayout?.cards[id])
    )
      act({ type: "ensureFreeCards", activeIds, columns: count, width });
  }, [free, complete, width, activeIds, value.freeLayout, count, act]);
  const gesture = useGesture(
    activeIds,
    enabled && !free,
    list,
    panel,
    act,
    () => setNotice(t("boards.gridCancelled")),
    base,
    count,
    !free && !filtered && !q.isError,
  );
  const d = gesture.drag;
  const geometry = useMemo(
    () =>
      gesture.operation
        ? preview(displayed, gesture.operation, count)
        : displayed,
    [displayed, gesture.drag, count],
  );
  const layout = useMemo(
    () => new Map(geometry.map((c) => [c.id, c])),
    [geometry],
  );

  useAutoAnimation(list, layout, d?.id, count);
  useLayoutEffect(() => {
    if (!d?.keyboard || !list.current) return;
    const tile = Array.from(list.current.children).find(
      (el) => (el as HTMLElement).dataset.id === d.id,
    );
    tile?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [d]);
  const virtual = displayed.length > 200;
  const [firstRow, setFirstRow] = useState(0);
  const [panelRows, setPanelRows] = useState(8);
  const [focusId, setFocusId] = useState("");
  const rows = useMemo(
    () =>
      Array.from(layout.values()).reduce(
        (end, c) => Math.max(end, c.y + c.h),
        0,
      ),
    [layout],
  );
  useLayoutEffect(() => {
    if (!panel.current) return;
    const el = panel.current;
    const update = () => setPanelRows(Math.ceil(el.clientHeight / STEP) + 3);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth) {
        setWidth(el.clientWidth);
        setCount(columns(el.clientWidth, window.innerWidth));
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);
  const key = JSON.stringify([boardId, filters, kind, status]);
  const restored = useRef("");
  useLayoutEffect(() => {
    if (free) {
      restored.current = "";
      return;
    }
    if (
      !complete ||
      !panel.current ||
      !list.current ||
      count !== columns(list.current.clientWidth, window.innerWidth) ||
      restored.current === key
    )
      return;
    restored.current = key;
    const anchor = scrollAnchors.get(key);
    const cell = anchor && layout.get(anchor.id);
    if (cell && anchor)
      panel.current.scrollTop =
        cell.y * STEP + list.current.offsetTop - anchor.offset;
  }, [complete, key, count, free]);
  function remember() {
    if (free || !panel.current || !list.current) return;
    if (virtual)
      setFirstRow(Math.max(0, Math.floor(panel.current.scrollTop / STEP) - 2));
    if (!complete) return;
    const top = panel.current.getBoundingClientRect().top;
    const node = Array.from(list.current.children).find(
      (c) => c.getBoundingClientRect().bottom > top,
    ) as HTMLElement | undefined;
    if (node?.dataset.id)
      scrollAnchors.set(key, {
        id: node.dataset.id,
        offset: node.getBoundingClientRect().top - top,
      });
  }
  const draggedCard = d && byId.get(d.id);
  const dragTitle = draggedCard ? entity(draggedCard).title : "";
  const statusNames = new Map(collection?.statuses.map((s) => [s.id, s.name]));
  return (
    <section className="board-grid-panel">
      <div
        className="board-grid-modes"
        role="group"
        aria-label={t("boards.gridViewMode")}
      >
        <button
          aria-pressed={!free}
          disabled={!ready}
          onClick={() => free && act({ type: "setGridMode", mode: "auto" })}
        >
          {t("boards.gridAuto")}
        </button>
        <button
          aria-pressed={free}
          disabled={!complete || !width}
          onClick={() =>
            !free &&
            act({
              type: "setGridMode",
              mode: "free",
              activeIds,
              columns: count,
              width,
            })
          }
        >
          {t("boards.gridFree")}
        </button>
      </div>
      {free && value.freeLayout && (
        <FreeBoard
          boardId={boardId}
          readOnly={readOnly}
          layout={value.freeLayout}
          ids={displayed.map((c) => c.id)}
          byId={byId}
          complete={complete}
          statuses={statusNames}
          enabled={enabled}
          act={act}
        />
      )}
      {q.isError ? (
        <p role="alert">
          {t("boards.gridLoadError")}{" "}
          <button
            onClick={() => {
              retryFailedPage.current = true;
              void q.refetch();
            }}
          >
            {t("common.tryAgain")}
          </button>
        </p>
      ) : !complete ? (
        <p role="status">{t("boards.gridLoading")}</p>
      ) : filtered ? (
        <p>
          {t("boards.gridFiltered")}{" "}
          <button
            onClick={() => {
              setStatus("");
              clear();
            }}
          >
            {t("boards.gridClear")}
          </button>
        </p>
      ) : null}
      <div
        ref={panel}
        className="board-grid-scroll"
        style={
          free
            ? {
                flex: "0 0 auto",
                minHeight: 0,
                overflow: "hidden",
                paddingBlock: 0,
              }
            : undefined
        }
        onScroll={remember}
      >
        <ul
          className="board-layout"
          ref={list}
          onFocusCapture={(e) =>
            setFocusId(
              (e.target as HTMLElement).closest("li")?.dataset.id ?? "",
            )
          }
          aria-label={t("boards.gridView")}
          style={{
            display: free ? "block" : undefined,
            gridTemplateColumns: `repeat(${count},minmax(0,1fr))`,
            height: !free && virtual ? rows * STEP - GAP : undefined,
          }}
        >
          {!free &&
            displayed.map((baseCell, i) => {
              const card = byId.get(baseCell.id)!;
              const v = entity(card),
                cell = layout.get(v.id)!,
                size =
                  cell.w === 1 && cell.h === 8
                    ? "small"
                    : cell.w === 1 && cell.h === 16
                      ? clampedLarge.has(cell.id) &&
                        !(d?.id === cell.id && d.edge)
                        ? "large"
                        : "medium"
                      : cell.w === 2 && cell.h === 16
                        ? "large"
                        : "custom";
              if (
                virtual &&
                v.id !== d?.id &&
                v.id !== focusId &&
                (cell.y + cell.h < firstRow || cell.y > firstRow + panelRows)
              )
                return null;
              const position = {
                gridColumn: `${cell.x + 1} / span ${cell.w}`,
                gridRow: `${cell.y + 1} / span ${cell.h}`,
              };
              return (
                <li
                  key={v.id}
                  data-id={v.id}
                  aria-posinset={i + 1}
                  aria-setsize={displayed.length}
                  tabIndex={0}
                  onKeyDown={(e) => gesture.keyboard(e, v.id)}
                  onPointerDown={(e) => gesture.pointer(e, v.id)}
                  data-size={size}
                  className={
                    "board-grid-tile" +
                    (d?.id === v.id && !d.edge ? " board-grid-destination" : "")
                  }
                  style={position}
                >
                  <GridCard
                    card={card}
                    size={size}
                    statusName={statusNames.get(v.statusId)}
                    enabled={enabled}
                    tile={() =>
                      list.current?.querySelector<HTMLElement>(
                        `[data-id="${v.id}"]`,
                      ) ?? null
                    }
                    begin={(mode) =>
                      gesture.begin(
                        v.id,
                        true,
                        mode === "resize" ? "corner" : undefined,
                      )
                    }
                    preset={(s) =>
                      act({
                        type: "resizeCard",
                        preset: true,
                        id: v.id,
                        w: s === "large" ? 2 : 1,
                        h: s === "small" ? 8 : 16,
                        columns: count,
                        activeIds,
                      })
                    }
                  />
                  {enabled &&
                    (["right", "bottom", "corner"] as const).map((edge) => (
                      <span
                        key={edge}
                        aria-hidden="true"
                        data-resize-edge={edge}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          gesture.pointer(e, v.id, edge);
                        }}
                      />
                    ))}
                </li>
              );
            })}
        </ul>
        {!cards?.length && !complete && !q.isError && (
          <div aria-hidden className="board-grid-skeleton" />
        )}
        {complete && !displayed.length && (
          <div>
            {t(filtered ? "boards.gridNoMatches" : "boardCards.empty")}{" "}
            {!filtered && !readOnly && <CreateMenu boardId={boardId} />}
          </div>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        {d
          ? t(d.edge ? "boards.gridDimensions" : "boards.gridPosition", {
              title: dragTitle,
              position: geometry.findIndex((c) => c.id === d.id) + 1,
              total: displayed.length,
              width: layout.get(d.id)?.w,
              height: layout.get(d.id)?.h,
            })
          : notice}
      </span>
    </section>
  );
}
