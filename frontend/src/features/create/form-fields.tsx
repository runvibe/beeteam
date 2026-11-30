import { useEffect, useId, useRef, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { t as tr } from "@/i18n";
import type { FormErrors } from "./creation-fields";

export function FieldError({ id, issue }: { id: string; issue?: string }) {
  return issue ? (
    <p id={id} className="creation-field-error">
      {tr(`creation.${issue}`)}
    </p>
  ) : null;
}

export function TextField({
  field,
  label,
  value,
  update,
  issue,
  multiline,
  required,
  type = "text",
  spellCheck,
}: {
  field: string;
  label: string;
  value: string;
  update: (value: string) => void;
  issue?: string;
  multiline?: boolean;
  required?: boolean;
  type?: string;
  spellCheck?: boolean;
}) {
  const id = useId();
  const shared = {
    id,
    value,
    "data-creation-field": field,
    "aria-invalid": issue ? true : undefined,
    "aria-describedby": issue ? `${id}-error` : undefined,
    "aria-required": required || undefined,
    spellCheck,
  };
  return (
    <div className="creation-field">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <Textarea
          {...shared}
          onChange={(event) => update(event.target.value)}
        />
      ) : (
        <Input
          {...shared}
          type={type}
          onChange={(event) => update(event.target.value)}
        />
      )}
      <FieldError id={`${id}-error`} issue={issue} />
    </div>
  );
}

export function OptionalFields({
  fields,
  issues,
  children,
}: {
  fields: string[];
  issues: FormErrors;
  children: ReactNode;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const hasError = Object.keys(issues).some((issue) =>
    fields.some((field) => issue === field || issue.startsWith(field + ".")),
  );
  useEffect(() => {
    if (hasError && details.current) details.current.open = true;
  }, [hasError]);
  return (
    <details ref={details} className="creation-optional">
      <summary>{tr("creation.optionalDetails")}</summary>
      <div className="creation-stack">{children}</div>
    </details>
  );
}
