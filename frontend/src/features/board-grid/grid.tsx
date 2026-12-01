import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DropdownMenu } from "radix-ui";
import { Check, Ellipsis, GripVertical } from "lucide-react";
import { useApi } from "@/api/context";
import type { Filters } from "@/api/types";
import { t, useLocale } from "@/i18n";
import { useUrlState } from "@/routing/query";
import { destination } from "@/routing/location";
import { openCardLink, openCardBody } from "@/routing/card-navigation";
import { CreateMenu } from "@/components/create-menu";
import { RecordedProgress } from "@/components/recorded-progress";
import { Choice } from "@/components/shared";
import { columns, pack, ROW, GAP } from "./layout";
import { sizes, type Preferences, type Operation } from "./order";
import {
  type Collection,
  type Kind,
  entity,
  enumeration,
  matches,
} from "./data";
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
}: {
  boardId: string;
  filters: Filters;
  kind: Kind;
  readOnly: boolean;
  value: Preferences;
  act: (op: Operation) => void;
  clear: () => void;
  ready: boolean;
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
  const complete = ready && q.isSuccess && !q.isFetching;
  const knownIds = useMemo(
    () => new Set(value.orderedCardIds),
    [value.orderedCardIds],
  );
  useEffect(() => {
    if (complete && ordered.some((c) => !knownIds.has(entity(c).id)))
      act({ type: "reconcile", ids: ordered.map((c) => entity(c).id) });
  }, [complete, ordered, knownIds, act]);
  const visible = useMemo(
    () => ordered.filter((c) => matches(c, filters, kind, status)),
    [ordered, filters, kind, status],
  );
  const ids = useMemo(() => visible.map((c) => entity(c).id), [visible]);
  const filtered = !!(
    status ||
    filters.title ||
    filters.executorAgentId ||
    filters.updatedFrom ||
    filters.blocked !== undefined ||
    kind !== "all"
  );
  const enabled = complete && !filtered;
  const baseCells = useMemo(
    () =>
      pack(
        ids.map((id) => value.sizeByCardId[id] ?? "small"),
        count,
      ),
    [ids, value.sizeByCardId, count],
  );
  const gesture = useGesture(
    ids,
    enabled,
    list,
    panel,
    act,
    () => setNotice(t("boards.gridCancelled")),
    baseCells,
    count,
    !filtered && !q.isError,
  );
  const d = gesture.drag;
  const layout = useMemo(() => {
    const sequence = ids.filter((id) => id !== d?.id);
    if (d) sequence.splice(d.index, 0, d.id);
    const cells = !d
      ? baseCells
      : pack(
          sequence.map((id) => value.sizeByCardId[id] ?? "small"),
          count,
        );
    return new Map(sequence.map((id, i) => [id, cells[i]]));
  }, [ids, d, count, value.sizeByCardId, baseCells]);
  useLayoutEffect(() => {
    if (!d?.keyboard || !list.current) return;
    const tile = Array.from(list.current.children).find(
      (el) => (el as HTMLElement).dataset.id === d.id,
    );
    tile?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [d]);
  const virtual = ids.length > 200;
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
    const update = () =>
      setPanelRows(Math.ceil(el.clientHeight / (ROW + GAP)) + 3);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const update = () => setCount(columns(el.clientWidth, window.innerWidth));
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
        cell.y * (ROW + GAP) + list.current.offsetTop - anchor.offset;
  }, [complete, key, count]);
  function remember() {
    if (!panel.current || !list.current) return;
    if (virtual)
      setFirstRow(
        Math.max(0, Math.floor(panel.current.scrollTop / (ROW + GAP)) - 2),
      );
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
  const draggedCard = visible.find((c) => entity(c).id === d?.id);
  const dragTitle = draggedCard ? entity(draggedCard).title : "";
  const statusNames = new Map(collection?.statuses.map((s) => [s.id, s.name]));
  return (
    <section className="board-grid-panel">
      <Choice
        label={t("boards.gridStatus")}
        value={status}
        onChange={setStatus}
        all={t("agents.all")}
        options={(collection?.statuses ?? []).map((s) => ({
          value: s.id,
          label: s.name,
        }))}
      />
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
      <div ref={panel} className="board-grid-scroll" onScroll={remember}>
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
            gridTemplateColumns: `repeat(${count},minmax(0,1fr))`,
            height: virtual ? rows * (ROW + GAP) - GAP : undefined,
          }}
        >
          {visible.map((card, i) => {
            const v = entity(card),
              cell = layout.get(v.id)!,
              size = value.sizeByCardId[v.id] ?? "small";
            if (
              virtual &&
              v.id !== d?.id &&
              v.id !== focusId &&
              (cell.y + cell.h < firstRow || cell.y > firstRow + panelRows)
            )
              return null;
            const href = destination(
              card.kind === "task"
                ? `/tasks/${card.task.slug}`
                : `/notes/${v.id}`,
            );
            const position = {
              gridColumn: `${cell.x + 1} / span ${cell.w}`,
              gridRow: `${cell.y + 1} / span ${cell.h}`,
            };
            return (
              <li
                key={v.id}
                data-id={v.id}
                aria-posinset={i + 1}
                aria-setsize={ids.length}
                data-size={size}
                className={
                  "board-grid-tile" +
                  (d?.id === v.id ? " board-grid-destination" : "")
                }
                style={position}
              >
                <article onClick={(e) => openCardBody(e, href)}>
                  <div className="board-grid-tools">
                    <span>
                      {t(card.kind === "task" ? "tasks.task" : "notes.note")}
                    </span>
                    <button
                      className="board-grid-handle"
                      disabled={!enabled && d?.id !== v.id}
                      aria-label={t("boards.gridMove", { title: v.title })}
                      onPointerDown={(e) => gesture.pointer(e, v.id)}
                      onKeyDown={(e) => gesture.keyboard(e, v.id)}
                    >
                      <GripVertical />
                    </button>
                    <DropdownMenu.Root>
                      <DropdownMenu.Trigger asChild>
                        <button
                          aria-label={t("boards.gridActions", {
                            title: v.title,
                          })}
                        >
                          <Ellipsis />
                        </button>
                      </DropdownMenu.Trigger>
                      <DropdownMenu.Portal>
                        <DropdownMenu.Content
                          onClick={(e) => e.stopPropagation()}
                          className="board-grid-menu"
                          align="end"
                        >
                          <DropdownMenu.Label>
                            {t("boards.gridSize")}
                          </DropdownMenu.Label>
                          {sizes.map((s) => (
                            <DropdownMenu.CheckboxItem
                              checked={size === s}
                              key={s}
                              onSelect={() =>
                                act({ type: "resize", id: v.id, size: s })
                              }
                            >
                              {t(`boards.gridSize_${s}`)}
                              <DropdownMenu.ItemIndicator>
                                <Check size={14} />
                              </DropdownMenu.ItemIndicator>
                            </DropdownMenu.CheckboxItem>
                          ))}
                          <DropdownMenu.Separator />
                          {(["before", "after"] as const).map((side) => {
                            const anchor =
                              ids[i + (side === "before" ? -1 : 1)];
                            return (
                              <DropdownMenu.Item
                                key={side}
                                disabled={!enabled || !anchor}
                                onSelect={() =>
                                  act({ type: "move", id: v.id, anchor, side })
                                }
                              >
                                {t(
                                  side === "before"
                                    ? "boards.gridBefore"
                                    : "boards.gridAfter",
                                )}
                              </DropdownMenu.Item>
                            );
                          })}
                        </DropdownMenu.Content>
                      </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                  </div>
                  <a href={href} onClick={openCardLink}>
                    {v.title}
                  </a>
                  <span className="board-grid-status">
                    {statusNames.get(v.statusId)}
                  </span>
                  <p>
                    {card.kind === "note"
                      ? card.note.excerpt
                      : card.task.description}
                  </p>
                  {card.kind === "task" && size !== "small" && (
                    <RecordedProgress
                      percent={card.task.progress.percent}
                      label={v.title}
                    />
                  )}
                </article>
              </li>
            );
          })}
        </ul>
        {!cards?.length && !complete && !q.isError && (
          <div aria-hidden className="board-grid-skeleton" />
        )}
        {complete && !visible.length && (
          <div>
            {t(filtered ? "boards.gridNoMatches" : "boardCards.empty")}{" "}
            {!filtered && !readOnly && <CreateMenu boardId={boardId} />}
          </div>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        {d
          ? t("boards.gridPosition", {
              title: dragTitle,
              position: d.index + 1,
              total: ids.length,
            })
          : notice}
      </span>
    </section>
  );
}
