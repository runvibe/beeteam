import { expect, it } from "vitest";
import {
  buildCreation,
  initialFields,
  validateCreation,
  type TaskFields,
} from "./creation-fields";
import { ids, uuid } from "@/api/seed";

it("preserves authored text and counts Unicode scalars and UTF-8 separately", () => {
  const fields = {
    ...initialFields("agent", []),
    name: "🛠".repeat(200),
    workInstructions: "## Rules\n\nKeep leading and trailing spaces  \n",
    rules: ["", "First rule"],
    accessLimits: ["Only use the given workspace."],
  };
  expect(validateCreation(fields)).toEqual({});
  expect(buildCreation(fields, ids.agent)).toMatchObject({
    body: {
      name: fields.name,
      workInstructions: fields.workInstructions,
      rules: ["First rule"],
      accessLimits: fields.accessLimits,
    },
  });
  expect(
    validateCreation({
      ...fields,
      name: "🛠".repeat(201),
      workInstructions: "é".repeat(32769),
    }),
  ).toEqual({
    name: "nameLength",
    workInstructions: "textLength",
  });
  expect(
    validateCreation({
      ...fields,
      imageUrl: "https://user:secret@example.com/avatar",
    }),
  ).toEqual({ imageUrl: "imageUrlError" });
});

it("keeps agent roles independent and permits a team with no workers", () => {
  const fields = {
    ...initialFields("team", []),
    name: "Research",
    leaderId: ids.agent,
  };
  expect(validateCreation(fields)).toEqual({});
  expect(buildCreation(fields, ids.task)).toEqual({
    operation: "createTeam",
    params: {},
    body: {
      name: "Research",
      leaderId: ids.agent,
      workerIds: [],
      purpose: "",
      context: "",
      coordinationContext: {
        source: "direct-human",
        mode: "manual",
        confirmationId: ids.task,
      },
    },
  });
  expect(validateCreation({ ...fields, workerIds: [ids.agent] })).toEqual({
    workerIds: "workerIsLeader",
  });
});

it("rejects duplicate names, all-final boards and a 51st column", () => {
  const fields = {
    ...initialFields("board", []),
    name: "Roadmap",
    teamId: ids.team,
  };
  const column = (name: string, isDone = false) => ({
    name,
    isDone,
    draftKey: name,
  });
  expect(
    validateCreation({ ...fields, statuses: [column("A"), column(" a ")] }),
  ).toEqual({ statuses: "duplicateColumns" });
  expect(
    validateCreation({ ...fields, statuses: [column("Done", true)] }),
  ).toEqual({ statuses: "nonFinalColumn" });
  const statuses = Array.from({ length: 50 }, (_, index) =>
    column(`Column ${index + 1}`),
  );
  expect(validateCreation({ ...fields, statuses })).toEqual({});
  expect(
    validateCreation({
      ...fields,
      statuses: [...statuses, column("Overflow")],
    }),
  ).toEqual({ statuses: "columnCount" });
  expect(
    buildCreation({ ...fields, statuses: statuses.slice(0, 1) }, ids.task),
  ).toMatchObject({
    body: {
      teamId: ids.team,
      autonomyMode: "manual",
      statuses: [{ name: "Column 1", isDone: false }],
    },
  });
});

const task: TaskFields = {
  ...initialFields("task", []),
  title: "Improve onboarding",
  boardId: ids.board,
  statusId: uuid(50),
  authorAgentId: ids.agent,
  executorAgentId: uuid(34),
  description: "Short description",
  specification: "## Requirements\n\n- Scope\n",
  projects: [
    {
      draftKey: ids.team,
      key: "api",
      name: "API",
      rootPath: "C:\\projects\\api",
    },
  ],
};

it("uses the task's explicit participants and effective automatic mode with manual preference", () => {
  expect(validateCreation(task)).toEqual({});
  expect(buildCreation(task, ids.task, "automatic")).toEqual({
    operation: "createTask",
    params: { boardId: ids.board },
    body: {
      title: task.title,
      statusId: task.statusId,
      authorAgentId: ids.agent,
      executorAgentId: uuid(34),
      description: task.description,
      specification: task.specification,
      autonomyMode: "manual",
      workScope: {
        projects: [{ key: "api", name: "API", rootPath: "C:\\projects\\api" }],
      },
      coordinationContext: {
        source: "direct-human",
        mode: "automatic",
        confirmationId: ids.task,
      },
    },
  });
  expect(buildCreation(task, ids.task, "standard")).toMatchObject({
    body: { coordinationContext: { mode: "manual" } },
  });
});

it("requires 1–100 projects and marks malformed roots, names and duplicate keys individually", () => {
  expect(validateCreation({ ...task, projects: [] })).toEqual({
    projects: "projectCount",
  });
  expect(
    validateCreation({
      ...task,
      projects: [
        ...task.projects,
        {
          ...task.projects[0],
          draftKey: ids.agent,
          rootPath: "./api",
          name: "",
        },
      ],
    }),
  ).toEqual({
    "projects.0.key": "duplicateProjects",
    "projects.1.key": "duplicateProjects",
    "projects.1.name": "nameLength",
    "projects.1.rootPath": "projectRootError",
  });
  const projects = Array.from({ length: 100 }, (_, index) => ({
    ...task.projects[0],
    key: `project-${index}`,
    draftKey: String(index),
    rootPath: `/work/${index}`,
  }));
  expect(validateCreation({ ...task, projects })).toEqual({});
  expect(
    validateCreation({ ...task, projects: [...projects, task.projects[0]] }),
  ).toEqual({ projects: "projectCount" });
});
