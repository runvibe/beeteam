import { v7 } from "uuid";
import { message, t as tr } from "@/i18n";
import type { StatusInput } from "./generated/kanban/StatusInput";
import type { ManualCreationApi } from "./manual-creation";
import { allocateSlug } from "./mock-slugs";
import type { Database } from "./seed";
import { ApiError } from "./types";

const human = { actorKind: "human", actorId: null } as const;
const available = <
  T extends { id: string; deletedAt: string | null; archivedAt: string | null },
>(
  rows: T[],
  id: string,
  field: string,
) => {
  const row = rows.find((item) => item.id === id);
  if (!row || row.archivedAt || row.deletedAt)
    throw new ApiError(409, "selection_changed", field);
  return row;
};

export function createMockManualCreation(
  db: Database,
  wait: () => Promise<void>,
): ManualCreationApi {
  const receipts = new Map<string, { payload: string; result: unknown }>();
  const lifecycle = () => {
    const createdAt = new Date().toISOString();
    return {
      id: v7(),
      createdAt,
      updatedAt: createdAt,
      archivedAt: null,
      deletedAt: null,
      version: 1,
    };
  };
  async function create<T>(
    operation: string,
    key: string,
    body: object,
    write: () => T,
  ) {
    await wait();
    const payload = JSON.stringify([operation, body]);
    const previous = receipts.get(key);
    if (previous) {
      if (previous.payload !== payload)
        throw new ApiError(
          409,
          "idempotency_conflict",
          message("creation.requestConflict"),
        );
      return structuredClone(previous.result) as T;
    }
    const result = write();
    receipts.set(key, { payload, result: structuredClone(result) });
    return structuredClone(result);
  }
  return {
    createAgent: (body, key) =>
      create("createAgent", key, body, () => {
        const agent = {
          roleDescription: "",
          workStyle: "",
          workInstructions: "",
          contextSummary: "",
          rules: [],
          accessLimits: [],
          image: null,
          ...body,
          ...lifecycle(),
          bindings: { leaderTeamId: null, workerTeamId: null },
          slug: allocateSlug(
            body.name,
            "agent",
            new Set(db.agents.map((item) => item.slug)),
          ),
        };
        db.agents.push(agent);
        return agent;
      }),
    createTeam: (body, key) =>
      create("createTeam", key, body, () => {
        const { workerIds = [], coordinationContext, ...profile } = body;
        const leader = available(db.agents, profile.leaderId, "leaderId");
        const workers = workerIds.map((id) =>
          available(db.agents, id, "workerIds"),
        );
        if (leader.bindings.leaderTeamId || workers.includes(leader))
          throw new ApiError(409, "selection_changed", "leaderId");
        if (
          workers.some((worker) => worker.bindings.workerTeamId) ||
          new Set(workerIds).size !== workerIds.length
        )
          throw new ApiError(409, "selection_changed", "workerIds");
        const team = {
          purpose: "",
          context: "",
          ...profile,
          ...lifecycle(),
          workerCount: workers.length,
          slug: allocateSlug(
            profile.name,
            "team",
            new Set(db.teams.map((item) => item.slug)),
          ),
          creationContext: {
            ...coordinationContext,
            actor: human,
            receivedAt: new Date().toISOString(),
          },
        };
        leader.bindings.leaderTeamId = team.id;
        for (const worker of workers) worker.bindings.workerTeamId = team.id;
        db.teams.push(team);
        return team;
      }),
    createBoard: (body, key) =>
      create("createBoard", key, body, () => {
        available(db.teams, body.teamId, "teamId");
        const initial: StatusInput[] =
          body.statuses ??
          [
            tr("creation.defaults.backlog"),
            tr("creation.defaults.todo"),
            tr("creation.defaults.doing"),
            tr("creation.defaults.review"),
            tr("creation.defaults.done"),
          ].map((name, index) => ({ name, isDone: index === 4 }));
        if (!initial.some((status) => !status.isDone) || initial.length > 50)
          throw new ApiError(
            400,
            "invalid_status_set",
            message("creation.nonFinalColumn"),
          );
        const names = initial.map((status) => status.name.trim().toLowerCase());
        if (names.includes("") || new Set(names).size !== names.length)
          throw new ApiError(
            409,
            "duplicate_status",
            message("creation.duplicateColumns"),
          );
        const board = {
          autonomyMode: body.autonomyMode ?? "manual",
          lastManagementChange: null,
          description: body.description ?? "",
          name: body.name,
          teamId: body.teamId,
          createdBy: human,
          ...lifecycle(),
        };
        const statuses = initial.map((status, position) => ({
          ...status,
          id: v7(),
          boardId: board.id,
          position,
          archivedAt: null,
          deletedAt: null,
          version: 1,
        }));
        db.boards.push(board);
        db.statuses.push(...statuses);
        return { ...board, statuses };
      }),
    createTask: (boardId, body, key) =>
      create("createTask", key, { boardId, body }, () => {
        const board = available(db.boards, boardId, "boardId");
        const statuses = db.statuses.filter(
          (status) =>
            status.boardId === boardId &&
            !status.archivedAt &&
            !status.deletedAt &&
            !status.isDone,
        );
        const status = body.statusId
          ? statuses.find((item) => item.id === body.statusId)
          : [...statuses].sort(
              (left, right) => left.position - right.position,
            )[0];
        if (!status) throw new ApiError(409, "selection_changed", "statusId");
        available(db.agents, body.authorAgentId, "authorAgentId");
        available(db.agents, body.executorAgentId, "executorAgentId");
        const effectiveMode =
          board.autonomyMode === "automatic" ? "automatic" : "manual";
        if (body.coordinationContext.mode !== effectiveMode)
          throw new ApiError(
            409,
            "coordination_mode_mismatch",
            message("creation.boardModeChanged"),
          );
        const { coordinationContext, workScope, ...fields } = body;
        if (!workScope.projects.length || workScope.projects.length > 100)
          throw new ApiError(
            400,
            "invalid_request",
            message("creation.projectCount"),
          );

        const record = lifecycle();
        const task = {
          description: "",
          specification: "",
          ...fields,
          ...record,
          boardId,
          parentId: null,
          slug: allocateSlug(
            body.title,
            "task",
            new Set(db.tasks.map((item) => item.slug)),
          ),
          statusId: status.id,
          autonomyMode: "manual" as const,
          currentSummary: "",
          position: String(db.tasks.length + 1).padStart(20, "0"),
          progress: { percent: 0, note: "" },
          block: { blocked: false, reason: null },
          childSummary: { total: 0, done: 0 },
          latestExecutionSummaryId: null,
          workScope: {
            status: "identified" as const,
            projects: workScope.projects,
            repositories: [],
          },
          executionContext: {
            rootTaskId: record.id,
            originBoardId: boardId,
            originBoardMode: board.autonomyMode,
            effectiveMode: effectiveMode as "manual" | "automatic",
          },
        };
        db.tasks.push(task);
        db.timeline.push({
          id: v7(),
          taskId: task.id,
          sequence: 1,
          type: "task.created",
          ...human,
          occurredAt: task.createdAt,
          deletedAt: null,
          data: {
            coordinationContext,
            parentId: null,
            authorAgentId: task.authorAgentId,
            executorAgentId: task.executorAgentId,
          },
        });
        return task;
      }),
  };
}
