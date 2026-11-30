import type { CreateAgent } from "./generated/ra/CreateAgent";
import type { CreateTeam as TeamContract } from "./generated/ra/CreateTeam";
import type { CreateBoard } from "./generated/kanban/CreateBoard";
import type { CreateTask as TaskContract } from "./generated/kanban/CreateTask";
import type { DirectHumanCreationContext as TeamHumanContext } from "./generated/ra/DirectHumanCreationContext";
import type { DirectHumanCreationContext as TaskHumanContext } from "./generated/kanban/DirectHumanCreationContext";
import type { BoardCreated } from "./generated/kanban/BoardCreated";
import type { Agent, Task, Team } from "./types";
import type { createTransport } from "./http-transport";

export type { CreateAgent, CreateBoard };
export type CreateTeam = Omit<TeamContract, "coordinationContext"> & {
  coordinationContext: TeamHumanContext;
};
export type CreateTask = Omit<TaskContract, "coordinationContext"> & {
  coordinationContext: TaskHumanContext;
};

export interface ManualCreationApi {
  createAgent(body: CreateAgent, key: string): Promise<Agent>;
  createTeam(body: CreateTeam, key: string): Promise<Team>;
  createBoard(body: CreateBoard, key: string): Promise<BoardCreated>;
  createTask(boardId: string, body: CreateTask, key: string): Promise<Task>;
}

export function createManualCreationApi(
  request: ReturnType<typeof createTransport>,
): ManualCreationApi {
  function post<T>(path: string, body: object, key: string) {
    return request<T>(path, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Idempotency-Key": key },
    });
  }
  return {
    createAgent: (body, key) => post("/agents", body, key),
    createTeam: (body, key) => post("/teams", body, key),
    createBoard: (body, key) => post("/boards", body, key),
    createTask: (boardId, body, key) =>
      post(`/boards/${encodeURIComponent(boardId)}/tasks`, body, key),
  };
}
