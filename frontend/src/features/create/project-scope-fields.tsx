import { useId } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t as tr } from "@/i18n";
import {
  maxProjects,
  newProject,
  type FormErrors,
  type ProjectDraft,
} from "./creation-fields";
import { FieldError, TextField } from "./form-fields";

export function ProjectScopeFields({
  projects,
  issues,
  update,
}: {
  projects: ProjectDraft[];
  issues: FormErrors;
  update: (projects: ProjectDraft[]) => void;
}) {
  const id = useId();
  const labels = {
    key: tr("creation.projectKey"),
    name: tr("creation.projectName"),
    rootPath: tr("creation.projectRoot"),
  };
  return (
    <fieldset
      className="creation-stack creation-items"
      aria-describedby={`${id}-hint${issues.projects ? ` ${id}-error` : ""}`}
    >
      <legend>{tr("creation.projects")}</legend>
      <p id={`${id}-hint`} className="creation-hint">
        {tr("creation.projectHint")}
      </p>
      {projects.map((project, index) => (
        <fieldset
          className="creation-project creation-grid"
          key={project.draftKey}
        >
          <legend>{tr("creation.projectNumber", { number: index + 1 })}</legend>
          {(Object.keys(labels) as Array<keyof typeof labels>).map((field) => {
            const name = `projects.${index}.${field}`;
            return (
              <TextField
                field={name}
                key={field}
                label={labels[field]}
                value={project[field]}
                issue={issues[name]}
                spellCheck={field === "name"}
                update={(text) =>
                  update(
                    projects.map((row, i) =>
                      index === i ? { ...row, [field]: text } : row,
                    ),
                  )
                }
                required
              />
            );
          })}
          {projects.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => update(projects.filter((_, i) => index !== i))}
              aria-label={tr("creation.removeProject", { number: index + 1 })}
            >
              <X aria-hidden="true" />
              {tr("creation.removeItem")}
            </Button>
          )}
        </fieldset>
      ))}
      <FieldError id={`${id}-error`} issue={issues.projects} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-creation-field="projects"
        disabled={projects.length >= maxProjects}
        onClick={() => update([...projects, newProject()])}
      >
        <Plus aria-hidden="true" />
        {tr("creation.addProject")}
      </Button>
    </fieldset>
  );
}
