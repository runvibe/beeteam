import { safeOrigin } from "@/routing/location";
import type {
  ChildDraft,
  CreationDraft,
  CreationDraftKind,
  CreationKind,
  CreationReceipt,
  DestinationField,
  DraftStore,
  ParentDraft,
} from "./creation-controller";
import { isUuid7, type Fields } from "./creation-fields";

export const creationKinds = {
  agents: "agent",
  teams: "team",
  boards: "board",
  tasks: "task",
  notes: "note",
} as const satisfies Record<CreationKind, CreationDraftKind>;
const paths = {
  agent: "agents",
  team: "teams",
  board: "boards",
  task: "tasks",
  note: "notes",
} as const;
const childFields = {
  team: { leaderId: "agent", workerIds: "agent" },
  board: { teamId: "team" },
  task: { boardId: "board", authorAgentId: "agent", executorAgentId: "agent" },
  note: { boardId: "board" },
} satisfies Record<string, Partial<Record<DestinationField, string>>>;

function validParent(
  kind: CreationDraftKind,
  params: URLSearchParams,
): ParentDraft | undefined {
  const parent = params.get("parentKind");
  const field = params.get("targetField");
  const id = params.get("parentDraftId");
  if (
    !parent ||
    !Object.hasOwn(childFields, parent) ||
    !field ||
    !id ||
    !isUuid7(id)
  )
    return;
  const fields: Partial<Record<string, string>> =
    childFields[parent as keyof typeof childFields];
  if (Object.hasOwn(fields, field) && fields[field] === kind)
    return {
      kind: parent as ParentDraft["kind"],
      id,
      field: field as DestinationField,
    };
}

export function readCreationRoute(kind: CreationDraftKind, url: string) {
  const params = new URLSearchParams(url.split("?")[1]);
  const uuid = (key: string) => {
    const value = params.get(key) ?? "";
    return isUuid7(value) ? value : undefined;
  };
  return {
    draftId: uuid("draftId"),
    boardId: uuid("boardId"),
    teamId: uuid("teamId"),
    statusId: uuid("statusId"),
    returnTo: safeOrigin(params.get("from")),
    parent: validParent(kind, params),
  };
}
export type CreationRoute = ReturnType<typeof readCreationRoute>;

export function draftPath(
  kind: CreationDraftKind,
  id: string,
  options: {
    origin?: string | null;
    parent?: ParentDraft;
  } = {},
) {
  const params = new URLSearchParams({ draftId: id });
  if (options.origin) params.set("from", options.origin);
  const parent = options.parent;
  if (parent) {
    params.set("parentKind", parent.kind);
    params.set("parentDraftId", parent.id);
    params.set("targetField", parent.field);
  }
  return `/create/${paths[kind]}?${params}`;
}

export function childKind(kind: CreationDraftKind, field: DestinationField) {
  return kind === "agent"
    ? undefined
    : (
        childFields[kind] as Partial<
          Record<DestinationField, ChildDraft["kind"]>
        >
      )[field];
}

export function returnDestination(
  kind: CreationDraftKind,
  route: CreationRoute,
  parent?: ParentDraft,
) {
  if (parent)
    return draftPath(parent.kind, parent.id, { origin: route.returnTo });
  const fallback =
    kind === "agent" || kind === "team" ? `/${paths[kind]}` : "/boards";
  return route.returnTo ?? fallback;
}

export function creationDestination(
  receipt: CreationReceipt,
  from?: string | null,
) {
  const id = receipt.kind === "boards" ? receipt.id : receipt.slug;
  const query = from ? `?${new URLSearchParams({ from })}` : "";
  return `/${receipt.kind}/${encodeURIComponent(id)}${query}`;
}

export function noteDestination(
  boardId: string,
  statusId: string,
  draftId: string,
  from?: string | null,
) {
  const params = new URLSearchParams({
    draftId,
    from: from ?? `/boards/${boardId}`,
  });
  if (statusId) params.set("statusId", statusId);
  return `/boards/${encodeURIComponent(boardId)}/notes/new?${params}`;
}

export async function checkParent(
  store: DraftStore,
  parent: ParentDraft,
  childKind: CreationDraftKind,
  childId: string,
) {
  const saved = await store.load<CreationDraft<Fields>>(parent.kind, parent.id);
  if (
    saved?.fields?.kind === parent.kind &&
    saved.child?.id === childId &&
    saved.child.kind === childKind &&
    saved.child.field === parent.field &&
    !saved.envelope
  )
    return saved;
  return null;
}

export function applyChildResult(
  fields: Fields,
  field: DestinationField,
  id: string,
): Fields | null {
  if (fields.kind === "team" && field === "workerIds")
    return {
      ...fields,
      workerIds: fields.workerIds.includes(id)
        ? fields.workerIds
        : [...fields.workerIds, id],
    };
  if (fields.kind === "team" && field === "leaderId")
    return { ...fields, leaderId: id };
  if (fields.kind === "board" && field === "teamId")
    return { ...fields, teamId: id };
  if (fields.kind === "task" && field === "authorAgentId")
    return { ...fields, authorAgentId: id };
  if (fields.kind === "task" && field === "executorAgentId")
    return { ...fields, executorAgentId: id };
  if ((fields.kind === "task" || fields.kind === "note") && field === "boardId")
    return { ...fields, boardId: id, statusId: "" };
  return null;
}
