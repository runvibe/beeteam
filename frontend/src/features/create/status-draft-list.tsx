import { useId } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t as tr } from "@/i18n";
import {
  maxColumns,
  newStatus,
  type FormErrors,
  type StatusDraft,
} from "./creation-fields";
import { FieldError, TextField } from "./form-fields";

export function StatusDraftList({
  statuses,
  issues,
  update,
}: {
  statuses: StatusDraft[];
  issues: FormErrors;
  update: (statuses: StatusDraft[]) => void;
}) {
  const id = useId();
  const edit = (index: number, patch: Partial<StatusDraft>) =>
    update(
      statuses.map((status, i) =>
        index === i ? { ...status, ...patch } : status,
      ),
    );
  const move = (index: number, delta: number) => {
    const next = [...statuses];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    update(next);
  };
  return (
    <fieldset
      className="creation-stack creation-items"
      aria-describedby={`${id}-hint${issues.statuses ? ` ${id}-error` : ""}`}
    >
      <legend>{tr("creation.columns")}</legend>
      <p id={`${id}-hint`} className="creation-hint">
        {tr("creation.columnsHint")}
      </p>
      <ol className="creation-columns">
        {statuses.map((status, index) => (
          <li className="creation-column" key={status.draftKey}>
            <TextField
              field={`statuses.${index}.name`}
              label={tr("creation.columnName", { number: index + 1 })}
              value={status.name}
              update={(name) => edit(index, { name })}
              issue={issues[`statuses.${index}.name`]}
              required
            />
            <label className="creation-check">
              <input
                type="checkbox"
                checked={status.isDone}
                onChange={(event) =>
                  edit(index, { isDone: event.target.checked })
                }
              />
              {tr("creation.finalColumn")}
            </label>
            <div className="creation-row-actions">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={index === 0}
                aria-label={tr("creation.moveColumnUp", { number: index + 1 })}
                onClick={() => move(index, -1)}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={index === statuses.length - 1}
                aria-label={tr("creation.moveColumnDown", {
                  number: index + 1,
                })}
                onClick={() => move(index, 1)}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={statuses.length === 1}
                aria-label={tr("creation.removeColumn", { number: index + 1 })}
                onClick={() => update(statuses.filter((_, i) => index !== i))}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <FieldError id={`${id}-error`} issue={issues.statuses} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-creation-field="statuses"
        disabled={statuses.length >= maxColumns}
        onClick={() => update([...statuses, newStatus()])}
      >
        <Plus aria-hidden="true" />
        {tr("creation.addColumn")}
      </Button>
    </fieldset>
  );
}
