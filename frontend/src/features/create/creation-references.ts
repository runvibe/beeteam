import type { BeeApi, Board, Entities } from "@/api/types";
import type { TaskAutonomyMode } from "@/api/generated/kanban/TaskAutonomyMode";
import { ApiError } from "@/api/types";
import type { Fields, FormErrors } from "./creation-fields";
import { effectiveTaskMode } from "./creation-fields";

export function isActive<
  T extends { archivedAt: string | null; deletedAt: string | null },
>(value: T | null | undefined): value is T {
  return !!value && !value.archivedAt && !value.deletedAt;
}

export function boardTaskMode(
  board: Board | null | undefined,
): TaskAutonomyMode | undefined {
  if (!isActive(board)) return;
  const mode = board.autonomyMode;
  if (mode === "automatic" || mode === "manual" || mode === "standard")
    return effectiveTaskMode(mode);
}

async function active<K extends "agents" | "boards" | "teams">(
  api: BeeApi,
  resource: K,
  id: string,
): Promise<Entities[K] | null> {
  try {
    const row = await api.get(resource, id);
    return isActive(row) ? row : null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function checkReferences(
  api: BeeApi,
  fields: Fields,
  displayedMode?: TaskAutonomyMode,
) {
  const issues: FormErrors = {};
  let board: Board | null = null;
  let statusId: string | undefined;
  switch (fields.kind) {
    case "team": {
      const [leader, workers] = await Promise.all([
        active(api, "agents", fields.leaderId),
        Promise.all(fields.workerIds.map((id) => active(api, "agents", id))),
      ]);
      if (!leader || leader.bindings.leaderTeamId)
        issues.leaderId = "selectionChanged";
      if (workers.some((worker) => !worker || !!worker.bindings.workerTeamId))
        issues.workerIds = "selectionChanged";
      break;
    }
    case "board":
      if (!(await active(api, "teams", fields.teamId)))
        issues.teamId = "selectionChanged";
      break;
    case "task":
    case "note": {
      const selection = await active(api, "boards", fields.boardId);
      board = selection;
      if (!board) issues.boardId = "selectionChanged";
      if (fields.kind === "task") {
        if (board && displayedMode && boardTaskMode(board) !== displayedMode)
          issues.boardId = "boardModeChanged";
        const [author, executor] = await Promise.all([
          active(api, "agents", fields.authorAgentId),
          fields.authorAgentId === fields.executorAgentId
            ? Promise.resolve(null)
            : active(api, "agents", fields.executorAgentId),
        ]);
        if (!author) issues.authorAgentId = "selectionChanged";
        if (
          !(fields.authorAgentId === fields.executorAgentId ? author : executor)
        )
          issues.executorAgentId = "selectionChanged";
      }
      if (board && (fields.kind === "task" || fields.statusId)) {
        const { items } = await api.list("statuses", board.id, {
          limit: 100,
          sortBy: "position",
        });
        const eligible = items.filter(
          (status) =>
            isActive(status) &&
            status.boardId === board?.id &&
            (fields.kind === "note" || !status.isDone),
        );
        if (
          fields.statusId
            ? !eligible.some((status) => status.id === fields.statusId)
            : !eligible.length
        )
          issues.statusId = "selectionChanged";
        else statusId = fields.statusId || eligible[0].id;
      }
      break;
    }
  }
  return { issues, board, statusId };
}

export async function contextualFields(
  api: BeeApi,
  fields: Fields,
  context: { boardId?: string; teamId?: string; statusId?: string },
) {
  if (fields.kind === "board" && context.teamId) {
    const team = await active(api, "teams", context.teamId);
    if (team)
      return { fields: { ...fields, teamId: team.id }, unavailable: false };
    return { fields, unavailable: true };
  }
  if ((fields.kind === "task" || fields.kind === "note") && context.boardId) {
    const board = await active(api, "boards", context.boardId);
    if (!board) return { fields, unavailable: true };
    if (!context.statusId)
      return { fields: { ...fields, boardId: board.id }, unavailable: false };
    const { items } = await api.list("statuses", board.id, { limit: 100 });
    const status = items.find(
      (item) =>
        item.id === context.statusId &&
        item.boardId === board.id &&
        isActive(item) &&
        (fields.kind === "note" || !item.isDone),
    );
    return {
      fields: { ...fields, boardId: board.id, statusId: status?.id ?? "" },
      unavailable: !status,
    };
  }
  return { fields, unavailable: false };
}
