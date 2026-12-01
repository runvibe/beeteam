import { useState } from "react";
import { useTaskCardMove, type TaskMoveStore } from "./task-card-move";
import { ArchivedNotes } from "./archived-notes";
import { MixedBoard } from "./mixed-board";
import { BoardGrid } from "./board-grid/grid";
import { usePreferences } from "./board-grid/use-preferences";
import { CreateMenu } from "@/components/create-menu";
import { useApiCompatibility } from "@/api/compatibility";
import { formatPercent, formatNumber, useLocale, t as tr } from "@/i18n";

import {
  RecordedProgress,
  recordedPercent,
} from "@/components/recorded-progress";
import { TaskParentReference } from "@/components/task-parent-reference";
import { CardKindMark } from "@/components/card-kind-mark";
import { KanbanCarousel } from "@/components/kanban-carousel";
import { useColumnPages } from "@/api/column-pages";
import { KanbanColumnViewport } from "@/components/kanban-column-viewport";
import { CardSymbol } from "@/components/card-symbol";
import { RelativeTime } from "@/components/relative-time";
import { CardExcerpt } from "@/components/card-excerpt";
import { useCardPages } from "@/api/card-pages";
import { CardListViewport } from "@/components/card-list-viewport";
import { BalancedCardGrid } from "@/components/balanced-card-grid";
import { openCardBody, openCardLink } from "@/routing/card-navigation";
import { FilterBar } from "@/components/filter-bar";
import { FilterPopover } from "@/components/filter-controls";
import { EntityFilter } from "@/components/entity-filter";
import {
  useUrlState,
  usePageSize,
  booleanValues,
  validDate,
} from "@/routing/query";
import {
  useLocation,
  destination,
  subroute,
  navigate,
  goBack,
} from "@/routing/location";
import { useQuery } from "@tanstack/react-query";
import { Settings, CheckCheck, LockKeyhole, ArrowUpLeft } from "lucide-react";
import { Tooltip } from "radix-ui";
import { useApi, useEntity, useList } from "@/api/context";
import type { BoardView, Filters, Status, Task } from "@/api/types";
import { useUi } from "@/state/ui";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SystemBadge } from "@/components/system-badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Choice, Search, QueryState, NoData } from "@/components/shared";
import { AgentName } from "@/components/names";
import { BoardSettings } from "./settings";
export function Boards() {
  useLocale();
  const selected = useUi((s) => s.boardId);
  return selected ? (
    <BoardScreen key={selected} id={selected} />
  ) : (
    <BoardIndex />
  );
}
function BoardIndex() {
  useLocale();
  const [name, setName] = useUrlState<string>("boards.name", ""),
    [teamId, setTeam] = useUrlState<string>("boards.teamId", ""),
    [archived, setArchived] = useUrlState<string>("boards.archived", "false", {
      values: booleanValues,
    }),
    [offset, setOffset] = useUrlState<number>("boards.offset", 0);
  const limit = usePageSize("boards", 12);
  const q = useCardPages("boards", {
    name: name || undefined,
    teamId: teamId || undefined,
    archived: archived === "" ? undefined : archived === "true",
    offset,
    limit,
    sortBy: "name",
  });
  const teams = useList("teams", "", { limit: 100, sortBy: "name" });
  return (
    <>
      <header className="page-heading listing-heading">
        <Button variant="outline" size="sm" onClick={() => navigate(destination("/create/boards"))}>{tr("creation.newBoard")}</Button>
        <div className="sr-only">
          <h1>{tr("common.boards")}</h1>
          <p>{tr("boards.aViewOfTheWorkDecisionsAndWhatComesNext")}</p>
        </div>
        <FilterBar
          inHeader
          search={
            <>
              <Search
                value={name}
                onChange={(v) => {
                  setName(v);
                  setOffset(0);
                }}
                label={tr("boards.searchBoards")}
              />
            </>
          }
          active={!!(name || teamId || archived !== "false")}
          onClear={() => {
            setName("");
            setTeam("");
            setArchived("false");
            setOffset(0);
          }}
        >
          <EntityFilter
            resource="teams"
            label={tr("boards.managingTeam")}
            value={teamId}
            onChange={(v) => {
              setTeam(v);
              setOffset(0);
            }}
          />
          <Choice
            label={tr("agents.registry")}
            value={archived}
            onChange={(v) => {
              setArchived(v);
              setOffset(0);
            }}
            options={[
              { value: "false", label: tr("agents.active") },
              { value: "true", label: tr("agents.archived") },
            ]}
          />
        </FilterBar>
      </header>
      <CardListViewport
        key={q.identity}
        state={q}
        label={tr("boards.boardList")}
      >
        {q.items && (
          <>
            {q.items.length ? (
              <BalancedCardGrid className="board-grid">
                {q.items.map((b) => (
                  <a
                    key={b.id}
                    className="board-card-link"
                    aria-label={b.name}
                    href={destination(`/boards/${b.id}`)}
                    onClick={openCardLink}
                  >
                    <Card className="board-card">
                      <CardKindMark kind="board" />
                      <CardHeader>
                        <CardDescription>
                          {teams.data?.items.find((t) => t.id === b.teamId)
                            ?.name ?? tr("boards.managingTeam")}
                        </CardDescription>
                        <CardTitle>{b.name}</CardTitle>
                        <SystemBadge system={b.system} />
                      </CardHeader>
                      <CardContent>
                        <CardExcerpt text={b.description} />
                      </CardContent>
                      <CardFooter className="justify-between gap-2">
                        <CardSymbol kind={b.autonomyMode} />
                        <span className="small-note">
                          <RelativeTime value={b.updatedAt} />
                        </span>
                      </CardFooter>
                    </Card>
                  </a>
                ))}
              </BalancedCardGrid>
            ) : (
              <NoData
                title={
                  name || teamId
                    ? tr("boards.noBoardsMatchTheFilters")
                    : tr("boards.noBoardsInThisRegistry")
                }
                description={tr("boards.adjustTheFiltersToBrowseOtherBoards")}
              />
            )}
          </>
        )}
      </CardListViewport>
    </>
  );
}
function BoardScreen({ id }: { id: string }) {
  useLocale();
  const api = useApi();
  const entity = useEntity("boards", id);
  const compatibility = useApiCompatibility();
  const [noteArchive, setNoteArchive] = useUrlState<string>("kanban.archivedNotes", "false", { values: ["false", "true"] });
  const mixed = compatibility.supports("boards.notes") && !!api.notes;
  const prefs = usePreferences(id, mixed);
  const [gridStatus, setGridStatus] = useUrlState<string>("grid.status", "");
  const [gridStatuses, setGridStatuses] = useState<Status[]>([]);
  const showGridStatus = mixed && noteArchive !== "true" && prefs.value.selectedView === "grid";
  const [kind, setKind] = useUrlState<"all" | "task" | "note">("kanban.kind", "all", { values: ["all", "task", "note"] });
  const [title, setTitle] = useUrlState<string>("kanban.title", ""),
    [blocked, setBlocked] = useUrlState<string>("kanban.blocked", "", {
      values: booleanValues,
    }),
    [executor, setExecutor] = useUrlState<string>("kanban.executor", ""),
    [updatedFrom, setUpdatedFrom] = useUrlState<string>(
      "kanban.updatedFrom",
      "",
      { validate: validDate },
    ),
    limit = Math.max(
      6,
      usePageSize(
        "kanban",
        Math.max(6, Math.ceil((innerHeight - 140) / 272) + 1),
      ),
    );
  const settings = useLocation().split("?")[0].endsWith("/settings");
  const setSettings = (open: boolean) =>
    open
      ? navigate(subroute(`/boards/${id}/settings`))
      : goBack(`/boards/${id}`);

  const filters: Filters = {
    title: title || undefined,
    blocked: blocked === "" ? undefined : blocked === "true",
    executorAgentId: executor || undefined,
    updatedFrom: updatedFrom ? new Date(updatedFrom).toISOString() : undefined,
    limitPerColumn: limit,
  };
  const clearCardFilters = () => {
    setGridStatus("");
    setTitle("");
    setExecutor("");
    setBlocked("");
    setUpdatedFrom("");
    setKind("all");
  };
  const q = useQuery({
    queryKey: ["board-view", id, filters],
    queryFn: () => api.board(id, filters),
    enabled: !mixed,
  });
  return (
    <>
      <Button
        variant="ghost"
        className="task-back"
        onClick={() => goBack("/boards")}
      >
        <ArrowUpLeft />
        {tr("common.back")}
      </Button>
      <QueryState query={entity}>
        {entity.data && (
          <header className="page-heading listing-heading">
            <div className="sr-only">
              <h1>{entity.data.name}</h1>
              <p>{entity.data.description}</p>
            </div>
            <div className="listing-heading-actions">
              {mixed && noteArchive !== "true" && (
                <div role="group" aria-label={tr("boards.gridViewMode")}>
                  {(["kanban", "grid"] as const).map(view => (
                    <Button key={view} size="sm"
                      variant={prefs.value.selectedView === view ? "secondary" : "ghost"}
                      aria-pressed={prefs.value.selectedView === view}
                      onClick={() => prefs.act({ type: "select", view })}>
                      {tr(view === "grid" ? "boards.gridView" : "boards.gridKanban")}
                    </Button>
                  ))}
                </div>
              )}
              {!entity.data.archivedAt && <CreateMenu boardId={id} />}
              {mixed && <Button variant="ghost" size="sm" aria-pressed={noteArchive === "true"} onClick={() => setNoteArchive(noteArchive === "true" ? "false" : "true")}>{tr(noteArchive === "true" ? "boardCards.backToCards" : "boardCards.archived")}</Button>}
              <FilterBar
                inHeader
                trailingAction={
                  <Tooltip.Root>
                    <Tooltip.Trigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="filter-icon"
                        aria-label={tr("boards.boardSettings")}
                        onClick={() => setSettings(true)}
                      >
                        <Settings aria-hidden="true" />
                      </Button>
                    </Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Content
                        className="navigation-tooltip"
                        sideOffset={6}
                      >
                        {tr("boards.boardSettings")}
                      </Tooltip.Content>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                }
                search={
                  <>
                    <Search
                      value={title}
                      onChange={setTitle}
                      label={tr(mixed ? "boardCards.search" : "boards.searchTasks")}
                    />
                  </>
                }
                active={!!(title || executor || blocked || updatedFrom || kind !== "all" || (showGridStatus && gridStatus))}
                onClear={clearCardFilters}
              >
                {mixed && <Choice label={tr("boardCards.kind")} value={kind} onChange={value => setKind(value as typeof kind)} options={[
                  { value: "all", label: tr("boardCards.all") }, { value: "task", label: tr("boardCards.tasks") }, { value: "note", label: tr("boardCards.notes") },
                ]} />}
                {showGridStatus && <Choice label={tr("boards.gridStatus")} value={gridStatus} onChange={setGridStatus}
                  all={tr("agents.all")} options={gridStatuses.map(status => ({ value: status.id, label: status.name }))} />}
                <EntityFilter
                  resource="agents"
                  label={tr("boards.executor")}
                  value={executor}
                  onChange={setExecutor}
                />
                <Choice
                  label={tr("boards.block")}
                  value={blocked}
                  onChange={setBlocked}
                  options={[
                    { value: "true", label: tr("boards.blocked") },
                    { value: "false", label: tr("boards.notBlocked") },
                  ]}
                  all={tr("agents.all")}
                />
                <FilterPopover
                  label={tr("boards.updatedSince")}
                  active={!!updatedFrom}
                  summary={updatedFrom}
                  onClear={() => setUpdatedFrom("")}
                >
                  <label className="date-filter">
                    {tr("boards.updatedSince")}
                    <input
                      aria-label={tr("boards.updatedSince")}
                      type="date"
                      value={updatedFrom}
                      onChange={(e) => setUpdatedFrom(e.target.value)}
                    />
                  </label>
                </FilterPopover>
              </FilterBar>
            </div>
          </header>
        )}
      </QueryState>

      {mixed && noteArchive !== "true" && (executor || blocked) && <p className="small-note" role="status">{tr("boardCards.taskOnlyFilters")}</p>}
      {mixed && prefs.error && (
        <p role="alert">{tr("boards.gridSaveError")} <button onClick={() => void prefs.retry()}>{tr("common.tryAgain")}</button></p>
      )}
      {mixed && noteArchive === "true" ? <ArchivedNotes boardId={id} />
        : mixed && !prefs.ready && !prefs.error && prefs.value.selectedView === "kanban" ? null
        : mixed && prefs.value.selectedView === "grid" ? (
          <BoardGrid key={id} boardId={id} filters={filters} kind={kind}
            readOnly={!!entity.data?.archivedAt} value={prefs.value} act={prefs.act}
            ready={prefs.ready || prefs.error} clear={clearCardFilters} onStatusesChange={setGridStatuses} />
        ) : mixed ? <MixedBoard boardId={id} filters={filters} kind={kind} readOnly={!!entity.data?.archivedAt} /> : <QueryState query={q}>
        {q.data && (
          <KanbanCarousel
            key={JSON.stringify(filters)}
            columns={q.data.columns.map((c) => ({
              id: c.status.id,
              name: c.status.name,
              total: c.total,
            }))}
          >
            {q.data.columns.map((c) => (
              <Column
                key={c.status.id}
                boardId={id}
                column={c}
                filters={filters}
              />
            ))}
          </KanbanCarousel>
        )}
      </QueryState>}
      {entity.data && (
        <BoardSettings
          board={entity.data}
          open={settings}
          onOpenChange={setSettings}
        />
      )}
    </>
  );
}
function Column({
  column,
  boardId,
  filters,
}: {
  column: BoardView["columns"][number];
  boardId: string;
  filters: Filters;
}) {
  useLocale();
  const page = useColumnPages(boardId, column, filters);
  return (
    <section className="kanban-column" aria-label={column.status.name}>
      <div className="column-heading">
        <span
          className={column.status.isDone ? "status-dot done" : "status-dot"}
        />
        <h2>{column.status.name}</h2>
        <span>{formatNumber(page.total)}</span>
      </div>
      <KanbanColumnViewport
        storageKey={JSON.stringify([boardId, column.status.id, filters])}
        state={page}
        label={column.status.name}
      >
        {page.items.map((t) => (
          <TaskCard key={t.id} task={t} />
        ))}
        {page.items.length === 0 && (
          <NoData
            title={tr("boards.noTasks")}
            description={tr("boards.noTasksMatchThisColumn")}
          />
        )}
      </KanbanColumnViewport>
    </section>
  );
}
export function TaskCard({ task, manualMove = false, moveStore }: { task: Task; manualMove?: boolean; moveStore?: TaskMoveStore }) {
  const move = useTaskCardMove(task, manualMove, moveStore);
  useLocale();
  const href = destination(`/tasks/${task.slug}`);
  return (
    <Card
      className={`task-card${manualMove ? " movable-task-card" : ""}${move.origin ? " note-card-origin" : ""}`}
      role="article"
      draggable={move.draggable}
      onDragStart={move.onDragStart}
      onDragEnd={move.onDragEnd}
      aria-busy={move.busy}
      data-board-task-id={manualMove ? task.id : undefined}
      data-parent-id={task.parentId ?? ""}
      data-task-id={task.id}
      data-blocked={task.block.blocked || undefined}
      onClick={(event) => openCardBody(event, href)}
    >
      {move.origin && <span className="note-origin-label">{tr("notes.dragOrigin")}</span>}
      <a
        draggable={move.draggable}
        className="task-card-main"
        aria-label={task.title}
        href={href}
        onClick={openCardLink}
      >
        <CardHeader>
          <CardTitle>{task.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <CardExcerpt
            text={task.currentSummary || tr("boards.noUpdateRecorded")}
          />
          {task.block.blocked && (
            <Badge variant="destructive">
              <LockKeyhole />
              {tr("boards.blocked2")}
            </Badge>
          )}
          <div className="progress-line">
            <RecordedProgress
              percent={task.progress?.percent}
              label={tr("tasks.progressOf", { title: task.title })}
            />
            <span>
              {recordedPercent(task.progress?.percent) === undefined
                ? tr("tasks.noData")
                : formatPercent(recordedPercent(task.progress?.percent))}
            </span>
          </div>
        </CardContent>
      </a>
      <TaskParentReference task={task} />
      <CardFooter className="justify-between gap-2">
        <AgentName id={task.executorAgentId} avatar />
        {task.childSummary.total > 0 && (
          <span className="check-count">
            <CheckCheck size={14} />
            {formatNumber(task.childSummary.done)}/
            {formatNumber(task.childSummary.total)}
          </span>
        )}
      </CardFooter>
      {move.error && <p className="note-card-error" role="alert">{move.error}</p>}
      {move.retry && <button type="button" onClick={move.retry}>{tr("notes.retry")}</button>}
    </Card>
  );
}
