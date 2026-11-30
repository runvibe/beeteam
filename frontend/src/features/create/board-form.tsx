import { t as tr } from "@/i18n";
import type { DestinationField } from "./creation-controller";
import type { BoardFields, FormErrors } from "./creation-fields";
import { OptionalFields, TextField } from "./form-fields";
import { ResourcePicker } from "./resource-picker";
import { StatusDraftList } from "./status-draft-list";

export function BoardForm({
  fields,
  issues,
  update,
  createRelated,
}: {
  fields: BoardFields;
  issues: FormErrors;
  update: (fields: BoardFields) => void;
  createRelated: (field: DestinationField) => void;
}) {
  return (
    <>
      <TextField
        field="name"
        label={tr("creation.name")}
        value={fields.name}
        issue={issues.name}
        update={(name) => update({ ...fields, name })}
        required
      />
      <ResourcePicker
        resource="teams"
        field="teamId"
        label={tr("creation.managingTeam")}
        value={fields.teamId}
        update={(teamId) => update({ ...fields, teamId })}
        issue={issues.teamId}
        createRelated={() => createRelated("teamId")}
        required
      />
      <StatusDraftList
        statuses={fields.statuses}
        issues={issues}
        update={(statuses) => update({ ...fields, statuses })}
      />
      <OptionalFields fields={["description"]} issues={issues}>
        <TextField
          field="description"
          label={tr("creation.description")}
          value={fields.description}
          issue={issues.description}
          update={(description) => update({ ...fields, description })}
          multiline
        />
      </OptionalFields>
    </>
  );
}
