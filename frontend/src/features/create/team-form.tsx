import { RoleIconSelect } from "@/components/team-role-icon";
import { t as tr } from "@/i18n";
import type { DestinationField } from "./creation-controller";
import type { FormErrors, TeamFields } from "./creation-fields";
import { OptionalFields, TextField } from "./form-fields";
import { ResourcePicker } from "./resource-picker";

export function TeamForm({
  fields,
  issues,
  update,
  createRelated,
  iconsSupported,
  disabled,
}: {
  fields: TeamFields;
  issues: FormErrors;
  update: (fields: TeamFields) => void;
  createRelated: (field: DestinationField) => void;
  iconsSupported: boolean;
  disabled: boolean;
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
        resource="agents"
        field="leaderId"
        label={tr("creation.leader")}
        value={fields.leaderId}
        update={(leaderId) => update({ ...fields, leaderId })}
        eligible={(agent) =>
          !agent.bindings.leaderTeamId && !fields.workerIds.includes(agent.id)
        }
        issue={issues.leaderId}
        createRelated={() => createRelated("leaderId")}
        required
      />
      <p className="creation-hint">{tr("creation.teamRolesHint")}</p>
      <OptionalFields
        fields={["purpose", "context", "workerIds"]}
        issues={issues}
      >
        <ResourcePicker
          resource="agents"
          field="workerIds"
          label={tr("creation.workers")}
          value={fields.workerIds}
          update={(id) =>
            update({
              ...fields,
              workerIds: fields.workerIds.includes(id)
                ? fields.workerIds.filter((worker) => worker !== id)
                : [...fields.workerIds, id],
            })
          }
          eligible={(agent) =>
            !agent.bindings.workerTeamId && agent.id !== fields.leaderId
          }
          issue={issues.workerIds}
          createRelated={() => createRelated("workerIds")}
        />
        <TextField
          field="purpose"
          label={tr("creation.purpose")}
          value={fields.purpose}
          issue={issues.purpose}
          update={(purpose) => update({ ...fields, purpose })}
          multiline
        />
        <TextField
          field="context"
          label={tr("creation.context")}
          value={fields.context}
          issue={issues.context}
          update={(context) => update({ ...fields, context })}
          multiline
        />
        {iconsSupported && (
          <div className="creation-grid">
            <RoleIconSelect
              role="leader"
              value={fields.leaderIconId ?? "crown"}
              disabled={disabled}
              onChange={(leaderIconId) => update({ ...fields, leaderIconId })}
            />
            <RoleIconSelect
              role="worker"
              value={fields.workerIconId ?? "user-round"}
              disabled={disabled}
              onChange={(workerIconId) => update({ ...fields, workerIconId })}
            />
          </div>
        )}
      </OptionalFields>
    </>
  );
}
