import { v7 } from "uuid";
import type { BoardAutonomyMode } from "@/api/generated/kanban/BoardAutonomyMode";
import type { StatusInput } from "@/api/generated/kanban/StatusInput";
import type { WorkProjectInput } from "@/api/generated/kanban/WorkProjectInput";
import type { TeamRoleIconId } from "@/api/generated/ra/TeamRoleIconId";
import type { CreationCommand, CreationDraftKind } from "./creation-controller";

export type AgentFields = {
  kind: "agent";
  name: string;
  roleDescription: string;
  workStyle: string;
  workInstructions: string;
  contextSummary: string;
  rules: string[];
  accessLimits: string[];
  imageUrl: string;
};
export type TeamFields = {
  kind: "team";
  name: string;
  leaderId: string;
  workerIds: string[];
  purpose: string;
  context: string;
  leaderIconId?: TeamRoleIconId;
  workerIconId?: TeamRoleIconId;
};
export type StatusDraft = StatusInput & { draftKey: string };
export type BoardFields = {
  kind: "board";
  name: string;
  teamId: string;
  description: string;
  statuses: StatusDraft[];
};
export type ProjectDraft = WorkProjectInput & { draftKey: string };
export type TaskFields = {
  kind: "task";
  title: string;
  boardId: string;
  statusId: string;
  authorAgentId: string;
  executorAgentId: string;
  projects: ProjectDraft[];
  description: string;
  specification: string;
};
export type NoteBoardFields = {
  kind: "note";
  boardId: string;
  statusId: string;
};

export type Fields =
  AgentFields | TeamFields | BoardFields | TaskFields | NoteBoardFields;
export type FormErrors = Partial<Record<string, string>>;
export const maxColumns = 50;
export const maxProjects = 100;

export const isUuid7 = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
export const effectiveTaskMode = (mode: BoardAutonomyMode) =>
  mode === "automatic" ? "automatic" : "manual";

export function initialFields<K extends CreationDraftKind>(
  kind: K,
  boardColumns: string[],
): Extract<Fields, { kind: K }>;
export function initialFields(
  kind: CreationDraftKind,
  boardColumns: string[],
): Fields {
  switch (kind) {
    case "agent":
      return {
        kind,
        name: "",
        roleDescription: "",
        workStyle: "",
        workInstructions: "",
        contextSummary: "",
        rules: [],
        accessLimits: [],
        imageUrl: "",
      };
    case "team":
      return {
        kind,
        name: "",
        leaderId: "",
        workerIds: [],
        purpose: "",
        context: "",
      };
    case "board":
      return {
        kind,
        name: "",
        teamId: "",
        description: "",
        statuses: boardColumns.map((name, position) => ({
          name,
          isDone: position === boardColumns.length - 1,
          draftKey: v7(),
        })),
      };
    case "task":
      return {
        kind,
        title: "",
        boardId: "",
        statusId: "",
        authorAgentId: "",
        executorAgentId: "",
        description: "",
        specification: "",
        projects: [newProject()],
      };
    case "note":
      return { kind, boardId: "", statusId: "" };
  }
}

export const newProject = (): ProjectDraft => ({
  draftKey: v7(),
  key: "",
  name: "",
  rootPath: "",
});
export const newStatus = (): StatusDraft => ({
  draftKey: v7(),
  name: "",
  isDone: false,
});
const hasName = (value: string) => !!value.trim() && [...value].length <= 200;
const withinTextLimit = (value: string) =>
  new TextEncoder().encode(value).length <= 65536;
const hasNoControls = (value: string) => !/\p{Cc}/u.test(value);

function validImage(value: string) {
  try {
    const url = new URL(value);
    return (
      ["http:", "https:", "codex:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

function validateStatuses(statuses: StatusDraft[], errors: FormErrors) {
  if (!statuses.length || statuses.length > maxColumns) {
    errors.statuses = "columnCount";
    return;
  }
  if (!statuses.some((status) => !status.isDone))
    errors.statuses = "nonFinalColumn";
  const names = statuses.map((status) => status.name.trim().toLowerCase());
  if (new Set(names.filter(Boolean)).size !== names.filter(Boolean).length)
    errors.statuses = "duplicateColumns";
  statuses.forEach((status, index) => {
    if (!hasName(status.name)) errors[`statuses.${index}.name`] = "nameLength";
  });
}

function validateProjects(projects: ProjectDraft[], errors: FormErrors) {
  if (!projects.length || projects.length > maxProjects) {
    errors.projects = "projectCount";
    return;
  }
  const seen = new Map<string, number>();
  projects.forEach(({ key, name, rootPath }, index) => {
    const prefix = `projects.${index}.`;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(key))
      errors[prefix + "key"] = "projectKeyError";
    else if (seen.has(key)) {
      errors[`projects.${seen.get(key)}.key`] = "duplicateProjects";
      errors[prefix + "key"] = "duplicateProjects";
    } else seen.set(key, index);
    if (!hasName(name) || !hasNoControls(name))
      errors[prefix + "name"] = "nameLength";
    if (
      ![...rootPath].length ||
      [...rootPath].length > 4096 ||
      !hasNoControls(rootPath) ||
      !/^(?:\/|\\\\|[a-z]:[\\/])/i.test(rootPath)
    )
      errors[prefix + "rootPath"] = "projectRootError";
  });
}

export function validateCreation(fields: Fields): FormErrors {
  const issues: FormErrors = {};
  const name = (field: string, value: string) => {
    if (!hasName(value)) issues[field] = "nameLength";
  };
  const selected = (field: string, value: string) => {
    if (!isUuid7(value)) issues[field] = "selectRequired";
  };
  const text = (field: string, value: string) => {
    if (!withinTextLimit(value)) issues[field] = "textLength";
  };
  if ("name" in fields) name("name", fields.name);
  if ("description" in fields) text("description", fields.description);
  switch (fields.kind) {
    case "agent":
      for (const field of [
        "roleDescription",
        "workStyle",
        "workInstructions",
        "contextSummary",
      ] as const)
        text(field, fields[field]);
      for (const field of ["rules", "accessLimits"] as const)
        fields[field].forEach((value, index) =>
          text(`${field}.${index}`, value),
        );
      if (fields.imageUrl.trim() && !validImage(fields.imageUrl.trim()))
        issues.imageUrl = "imageUrlError";
      break;
    case "team":
      selected("leaderId", fields.leaderId);
      if (fields.leaderId && fields.workerIds.includes(fields.leaderId))
        issues.workerIds = "workerIsLeader";
      else if (
        fields.workerIds.some((value) => !isUuid7(value)) ||
        new Set(fields.workerIds).size !== fields.workerIds.length
      )
        issues.workerIds = "selectRequired";
      text("purpose", fields.purpose);
      text("context", fields.context);
      break;
    case "board":
      selected("teamId", fields.teamId);
      validateStatuses(fields.statuses, issues);
      break;
    case "task":
      name("title", fields.title);
      selected("boardId", fields.boardId);
      selected("authorAgentId", fields.authorAgentId);
      selected("executorAgentId", fields.executorAgentId);
      if (fields.statusId) selected("statusId", fields.statusId);
      text("specification", fields.specification);
      validateProjects(fields.projects, issues);
      break;
    case "note":
      selected("boardId", fields.boardId);
      break;
  }
  return issues;
}

export function buildCreation(
  fields: Exclude<Fields, NoteBoardFields>,
  confirmationId: string,
  boardMode?: BoardAutonomyMode,
): CreationCommand {
  const human = { source: "direct-human", confirmationId } as const;
  switch (fields.kind) {
    case "agent": {
      const { kind, rules, accessLimits, imageUrl, ...profile } = fields;
      return {
        operation: "createAgent",
        params: {},
        body: {
          ...profile,
          name: profile.name.trim(),
          ...(imageUrl.trim()
            ? { image: { kind: "external", url: imageUrl.trim() } }
            : {}),
          rules: rules.filter((rule) => rule.trim()),
          accessLimits: accessLimits.filter((limit) => limit.trim()),
        },
      };
    }
    case "team": {
      const { kind, ...team } = fields;
      return {
        operation: "createTeam",
        params: {},
        body: {
          ...team,
          name: team.name.trim(),
          coordinationContext: { ...human, mode: "manual" },
        },
      };
    }
    case "board": {
      const { kind, statuses, ...board } = fields;
      return {
        operation: "createBoard",
        params: {},
        body: {
          ...board,
          name: board.name.trim(),
          autonomyMode: "manual",
          statuses: statuses.map(({ name, isDone }) => ({
            name: name.trim(),
            isDone,
          })),
        },
      };
    }
    case "task": {
      if (!boardMode) throw new Error("task_requires_board_mode");
      const { kind, boardId, statusId, projects, ...task } = fields;
      return {
        operation: "createTask",
        params: { boardId },
        body: {
          ...task,
          title: task.title.trim(),
          ...(statusId ? { statusId } : {}),
          autonomyMode: "manual",
          workScope: {
            projects: projects.map(({ key, name, rootPath }) => ({
              key,
              name,
              rootPath,
            })),
          },
          coordinationContext: { ...human, mode: effectiveTaskMode(boardMode) },
        },
      };
    }
  }
}
