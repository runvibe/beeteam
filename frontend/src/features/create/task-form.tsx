import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/api/context";
import type { TaskAutonomyMode } from "@/api/generated/kanban/TaskAutonomyMode";
import { Button } from "@/components/ui/button";
import { t as tr } from "@/i18n";
import type { DestinationField } from "./creation-controller";
import type { FormErrors, TaskFields } from "./creation-fields";
import { isActive } from "./creation-references";
import { FieldError, OptionalFields, TextField } from "./form-fields";
import { ResourcePicker } from "./resource-picker";
import { ProjectScopeFields } from "./project-scope-fields";

export function TaskForm({
  fields,
  mode,
  issues,
  update,
  createRelated,
}: {
  fields: TaskFields;
  mode?: TaskAutonomyMode;
  issues: FormErrors;
  update: (fields: TaskFields) => void;
  createRelated: (field: DestinationField) => void;
}) {
  return (
    <>
      <TextField
        field="title"
        label={tr("creation.title")}
        value={fields.title}
        issue={issues.title}
        update={(title) => update({ ...fields, title })}
        required
      />
      <ResourcePicker
        resource="boards"
        field="boardId"
        label={tr("creation.board")}
        value={fields.boardId}
        issue={issues.boardId}
        update={(boardId) => update({ ...fields, boardId, statusId: "" })}
        createRelated={() => createRelated("boardId")}
        required
      />
      {mode && (
        <p className="creation-hint" role="status">
          {tr(
            mode === "automatic"
              ? "creation.taskAutomaticHint"
              : "creation.taskManualHint",
          )}
        </p>
      )}
      {fields.boardId && (
        <StatusChoice
          boardId={fields.boardId}
          statusId={fields.statusId}
          issue={issues.statusId}
          update={(statusId) => update({ ...fields, statusId })}
        />
      )}
      <div className="creation-grid">
        <ResourcePicker
          resource="agents"
          field="authorAgentId"
          label={tr("creation.author")}
          value={fields.authorAgentId}
          issue={issues.authorAgentId}
          update={(authorAgentId) => update({ ...fields, authorAgentId })}
          createRelated={() => createRelated("authorAgentId")}
          required
        />
        <ResourcePicker
          resource="agents"
          field="executorAgentId"
          label={tr("creation.executor")}
          value={fields.executorAgentId}
          issue={issues.executorAgentId}
          update={(executorAgentId) => update({ ...fields, executorAgentId })}
          createRelated={() => createRelated("executorAgentId")}
          required
        />
      </div>
      <ProjectScopeFields
        projects={fields.projects}
        issues={issues}
        update={(projects) => update({ ...fields, projects })}
      />
      <OptionalFields fields={["description", "specification"]} issues={issues}>
        <TextField
          field="description"
          label={tr("creation.shortDescription")}
          value={fields.description}
          issue={issues.description}
          update={(description) => update({ ...fields, description })}
          multiline
        />
        <TextField
          field="specification"
          label={tr("creation.specification")}
          value={fields.specification}
          issue={issues.specification}
          update={(specification) => update({ ...fields, specification })}
          multiline
        />
      </OptionalFields>
    </>
  );
}

export function StatusChoice({
  boardId,
  statusId,
  issue,
  update,
  allowFinal = false,
}: {
  boardId: string;
  statusId: string;
  issue?: string;
  update: (id: string) => void;
  allowFinal?: boolean;
}) {
  const api = useApi(),
    id = useId();
  const statuses = useQuery({
    queryKey: ["statuses", boardId, "creation"],
    queryFn: ({ signal }) =>
      api.list("statuses", boardId, { limit: 100, sortBy: "position" }, signal),
  });
  const items = (statuses.data?.items ?? []).filter(
    (status) => isActive(status) && (allowFinal || !status.isDone),
  );
  const unavailable =
    !!statusId && !items.some((status) => status.id === statusId);
  return (
    <div className="creation-field">
      <label htmlFor={id}>{tr("creation.initialColumn")}</label>
      <select
        id={id}
        value={statusId}
        onChange={(event) => update(event.target.value)}
        aria-invalid={!!issue || undefined}
        data-creation-field="statusId"
        aria-describedby={issue ? `${id}-error` : undefined}
        disabled={!statuses.isSuccess}
      >
        <option value="">
          {items.length
            ? tr("creation.firstColumn", { name: items[0].name })
            : tr("creation.firstAvailableColumn")}
        </option>
        {unavailable && (
          <option value={statusId} disabled>
            {tr("creation.previousColumn")}
          </option>
        )}
        {items.map((status) => (
          <option key={status.id} value={status.id}>
            {status.name}
          </option>
        ))}
      </select>
      {statuses.isPending && (
        <p role="status" className="creation-hint">
          {tr("creation.loadingChoices")}
        </p>
      )}
      {statuses.isError && (
        <div role="alert" className="creation-inline">
          <p>{tr("creation.choiceLoadFailed")}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void statuses.refetch()}
          >
            {tr("common.tryAgain")}
          </Button>
        </div>
      )}
      {statuses.isSuccess && !items.length && (
        <p className="creation-hint">{tr("creation.noColumns")}</p>
      )}
      <FieldError id={`${id}-error`} issue={issue} />
    </div>
  );
}
