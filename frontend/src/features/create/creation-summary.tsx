import type { ReactNode } from "react";
import { useEntity } from "@/api/context";
import { t as tr } from "@/i18n";
import type { Fields } from "./creation-fields";

function SummaryItem({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return children ? (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  ) : null;
}

function Selection({
  resource,
  id,
  label,
}: {
  resource: "agents" | "teams" | "boards";
  id: string;
  label: string;
}) {
  const selected = useEntity(resource, id);
  return <SummaryItem label={label}>{selected.data?.name}</SummaryItem>;
}

export function CreationSummary({
  fields,
}: {
  fields: Exclude<Fields, { kind: "note" }>;
}) {
  const label = "title" in fields ? fields.title : fields.name;
  if (!label.trim()) return null;
  return (
    <dl className="creation-summary" aria-label={tr("creation.summaryLabel")}>
      <SummaryItem
        label={tr(fields.kind === "task" ? "creation.title" : "creation.name")}
      >
        {label}
      </SummaryItem>
      {fields.kind === "team" && (
        <>
          <Selection
            resource="agents"
            id={fields.leaderId}
            label={tr("creation.leader")}
          />
          <SummaryItem label={tr("creation.workers")}>
            {String(fields.workerIds.length)}
          </SummaryItem>
        </>
      )}
      {fields.kind === "board" && (
        <>
          <Selection
            resource="teams"
            id={fields.teamId}
            label={tr("creation.managingTeam")}
          />
          <SummaryItem label={tr("creation.columns")}>
            {String(fields.statuses.length)}
          </SummaryItem>
        </>
      )}
      {fields.kind === "task" && (
        <>
          <Selection
            resource="boards"
            id={fields.boardId}
            label={tr("creation.board")}
          />
          <Selection
            resource="agents"
            id={fields.authorAgentId}
            label={tr("creation.author")}
          />
          <Selection
            resource="agents"
            id={fields.executorAgentId}
            label={tr("creation.executor")}
          />
        </>
      )}
    </dl>
  );
}
