import { useApiCompatibility } from "@/api/compatibility";
import { Fragment, useMemo } from "react";
import { useInfiniteQuery, useQueries } from "@tanstack/react-query";
import { useApi, useList } from "@/api/context";
import type { BoardCardsPage, BoardCard, BoardCardFilters } from "@/api/notes";
import type { Filters, Status } from "@/api/types";
import { nextPageOffset } from "@/api/page-continuation";
import { KanbanCarousel } from "@/components/kanban-carousel";
import { KanbanColumnViewport } from "@/components/kanban-column-viewport";
import { QueryState, NoData } from "@/components/shared";
import { CreateMenu } from "@/components/create-menu";
import { formatNumber, t, useLocale } from "@/i18n";
import { NoteCard } from "./notes/note-card";
import { BoardInsertionPlaceholder, NoteDragProvider, NoteDropColumn, useNoteDrag } from "./notes/note-board-drag";
import { TaskCard } from "./boards";

const cardId = (card: BoardCard) => card.kind === "note" ? card.note.id : card.task.id;
function cardFilters(filters: Filters, kind: "all" | "task" | "note", statusId: string): BoardCardFilters {
  return { statusId, kind, title: filters.title, executorAgentId: filters.executorAgentId, blocked: filters.blocked, updatedFrom: filters.updatedFrom, limit: filters.limitPerColumn ?? 20 };
}
export function MixedBoard({ boardId, filters, kind, readOnly = false }: { boardId: string; filters: Filters; kind: "all" | "task" | "note"; readOnly?: boolean }) {
  const api = useApi();
  const statuses = useList("statuses", boardId, { limit: 100, sortBy: "position" });
  const columns = statuses.data?.items ?? [];
  const queries = useQueries({ queries: columns.map(status => {
    const query = cardFilters(filters, kind, status.id);
    return { queryKey: ["board-cards-first", boardId, query], queryFn: ({ signal }: { signal: AbortSignal }) => api.notes!.listBoardCards(boardId, query, signal) };
  }) });
  return <NoteDragProvider><QueryState query={statuses}>
    <KanbanCarousel columns={columns.map((s, i) => ({ id: s.id, name: s.name, total: queries[i]?.data?.total ?? 0 }))}>
      {columns.map((status, i) => <QueryState key={status.id} query={queries[i]}>
        {queries[i].data && <MixedColumn boardId={boardId} status={status} columns={columns} filters={cardFilters(filters, kind, status.id)} first={queries[i].data!} readOnly={readOnly} />}
      </QueryState>)}
    </KanbanCarousel>
  </QueryState></NoteDragProvider>;
}
function MixedColumn({ boardId, status, columns, filters, first, readOnly }: { boardId: string; status: Status; columns: Status[]; filters: BoardCardFilters; first: BoardCardsPage; readOnly: boolean }) {
  useLocale();
  const api = useApi();
  const drag = useNoteDrag();
  const compatibility = useApiCompatibility();
  const mixedOrder = compatibility.supports("boards.mixed-order");
  const query = useInfiniteQuery({
    queryKey: ["board-cards", boardId, filters],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => api.notes!.listBoardCards(boardId, { ...filters, offset: pageParam }, signal),
    initialData: { pages: [first], pageParams: [0] },
    getNextPageParam: (last, pages) => nextPageOffset(last, pages, cardId),
  });
  const cards = useMemo(() => [...new Map(query.data.pages.flatMap(p => p.items).map(card => [cardId(card), card])).values()], [query.data]);
  const page = query.data.pages[0];
  const noteIds = cards.filter(c => c.kind === "note").map(cardId);
  const orderedIds = mixedOrder ? cards.map(cardId) : noteIds;
  const items = useMemo(() => cards.map(card => ({ id: cardId(card) })), [cards]);
  const canAppendCards = cards.length >= page.total;
  const state = { items, hasMore: query.hasNextPage, fetching: query.isFetching, error: query.error,
    loadMore: () => { if (query.hasNextPage && !query.isFetching && !query.error) void query.fetchNextPage({ cancelRefetch: false }); },
    retry: () => query.isFetchNextPageError ? query.fetchNextPage({ cancelRefetch: false }) : query.refetch() };
  return <NoteDropColumn boardId={boardId} statusId={status.id} disabled={readOnly || !!status.archivedAt} label={status.name} mixedOrder={mixedOrder} canAppendCards={canAppendCards} canAppend={noteIds.length >= page.noteTotal} canAppendTasks={cards.filter(card => card.kind === "task").length >= page.taskTotal}>
    <div className="column-heading"><span className={status.isDone ? "status-dot done" : "status-dot"} /><h2>{status.name}</h2><span>{formatNumber(page.total)}</span>{!readOnly && <CreateMenu boardId={boardId} statusId={status.id} />}</div>
    <p className="small-note mixed-column-counts">{t("boardCards.counts", { tasks: page.taskTotal, notes: page.noteTotal })}</p>
    <KanbanColumnViewport storageKey={JSON.stringify(["mixed", boardId, filters])} label={status.name} state={state}>
      {cards.map(card => {
        const id = cardId(card);
        const index = orderedIds.indexOf(id);
        return <Fragment key={id}>
          {mixedOrder && <BoardInsertionPlaceholder statusId={status.id} beforeCardId={id} />}
          {card.kind === "task"
            ? <TaskCard task={card.task} manualMove={!readOnly && !status.archivedAt && compatibility.supports("tasks.manual-move")} />
            : <NoteCard note={card.note} mixedOrder={mixedOrder} readOnly={readOnly || !!status.archivedAt} canAppend={mixedOrder ? canAppendCards : noteIds.length >= page.noteTotal} columns={readOnly ? [] : columns} previousNoteId={orderedIds[index - 1]} nextNoteId={orderedIds[index + 1]} afterNextNoteId={orderedIds[index + 2]} />}
        </Fragment>;
      })}
      {mixedOrder && <BoardInsertionPlaceholder statusId={status.id} beforeCardId={null} />}
      {!cards.length && !query.isFetching && !query.error && !drag?.dragged && !drag?.moving && <NoData title={t("boardCards.empty")} description={t("boardCards.emptyDescription")} />}
    </KanbanColumnViewport>
  </NoteDropColumn>;
}
