import { Button } from "@/components/ui/button";
import { t as tr } from "@/i18n";
import { OptionalFields, TextField } from "./form-fields";
import type { AgentFields, FormErrors } from "./creation-fields";

const profileText = [
  "roleDescription",
  "workStyle",
  "workInstructions",
  "contextSummary",
] as const;
const profileLists = {
  rules: {
    labelKey: "creation.rules",
    item: "creation.rulesItem",
    add: "creation.rulesAdd",
  },
  accessLimits: {
    labelKey: "creation.accessLimits",
    item: "creation.accessLimitsItem",
    add: "creation.accessLimitsAdd",
  },
} as const;
const listFields = Object.keys(profileLists) as Array<
  keyof typeof profileLists
>;

export function AgentForm({
  fields,
  issues,
  update,
}: {
  fields: AgentFields;
  issues: FormErrors;
  update: (fields: AgentFields) => void;
}) {
  const labels = {
    roleDescription: tr("creation.roleDescription"),
    workStyle: tr("creation.workStyle"),
    workInstructions: tr("creation.workInstructions"),
    contextSummary: tr("creation.contextSummary"),
  };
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
      <OptionalFields
        fields={[...profileText, ...listFields, "imageUrl"]}
        issues={issues}
      >
        {profileText.map((field) => (
          <TextField
            key={field}
            field={field}
            label={labels[field]}
            value={fields[field]}
            issue={issues[field]}
            update={(value) => update({ ...fields, [field]: value })}
            multiline
          />
        ))}
        {listFields.map((field) => (
          <fieldset className="creation-stack creation-items" key={field}>
            <legend>{tr(profileLists[field].labelKey)}</legend>
            {fields[field].map((value, index) => (
              <div className="creation-inline-item" key={index}>
                <TextField
                  field={`${field}.${index}`}
                  label={tr(profileLists[field].item, { number: index + 1 })}
                  value={value}
                  issue={issues[`${field}.${index}`]}
                  update={(text) =>
                    update({
                      ...fields,
                      [field]: fields[field].map((item, position) =>
                        position === index ? text : item,
                      ),
                    })
                  }
                  multiline
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    update({
                      ...fields,
                      [field]: fields[field].filter(
                        (_, position) => position !== index,
                      ),
                    })
                  }
                >
                  {tr("creation.removeItem")}
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                update({ ...fields, [field]: [...fields[field], ""] })
              }
            >
              {tr(profileLists[field].add)}
            </Button>
          </fieldset>
        ))}
        <TextField
          field="imageUrl"
          label={tr("creation.imageUrl")}
          type="url"
          value={fields.imageUrl}
          issue={issues.imageUrl}
          update={(imageUrl) => update({ ...fields, imageUrl })}
          spellCheck={false}
        />
      </OptionalFields>
    </>
  );
}
