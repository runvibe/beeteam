import { ApiError, type BeeApi } from "@/api/types";
import { message } from "@/i18n";
import type { CreationEnvelope, CreationReceipt } from "./creation-controller";
import { isUuid7 } from "./creation-fields";

function receipt(
  kind: "agents" | "teams" | "tasks",
  result: { id: string; slug: string },
): CreationReceipt;
function receipt(kind: "boards", result: { id: string }): CreationReceipt;
function receipt(
  kind: CreationReceipt["kind"],
  result: { id: string; slug?: string },
): CreationReceipt {
  if (!result || typeof result.id !== "string" || !isUuid7(result.id))
    throw new ApiError(
      201,
      "invalid_response",
      message("errors.theApiReturnedAnInvalidResponse"),
    );
  if (kind === "boards") return { kind, id: result.id };
  if (
    typeof result.slug !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(result.slug)
  )
    throw new ApiError(
      201,
      "invalid_response",
      message("errors.theApiReturnedAnInvalidResponse"),
    );
  return { kind, id: result.id, slug: result.slug };
}

export async function sendCreation(
  api: BeeApi,
  command: CreationEnvelope,
): Promise<CreationReceipt> {
  const port = api.manualCreation;
  if (!port) throw new ApiError(404, "creation_unavailable", "");
  const key = command.idempotencyKey;
  switch (command.operation) {
    case "createAgent":
      return receipt("agents", await port.createAgent(command.body, key));
    case "createTeam":
      return receipt("teams", await port.createTeam(command.body, key));
    case "createBoard":
      return receipt("boards", await port.createBoard(command.body, key));
    case "createTask":
      return receipt(
        "tasks",
        await port.createTask(command.params.boardId, command.body, key),
      );
  }
}
