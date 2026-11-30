import { useDeferredValue, useId, useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useApi, useEntity } from "@/api/context";
import { nextPageOffset } from "@/api/page-continuation";
import type { Entities } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t as tr } from "@/i18n";
import { isActive } from "./creation-references";
import { FieldError } from "./form-fields";

type Resource = "agents" | "boards" | "teams";
const creationLabel = {
  agents: "newAgent",
  teams: "newTeam",
  boards: "newBoard",
} as const;

export function ResourcePicker<K extends Resource>({
  resource,
  field,
  label,
  value,
  update,
  issue,
  eligible = () => true,
  createRelated,
  required,
}: {
  resource: K;
  field: string;
  label: string;
  value: string | string[];
  update: (id: string) => void;
  issue?: string;
  eligible?: (row: Entities[K]) => boolean;
  createRelated: () => void;
  required?: boolean;
}) {
  const api = useApi();
  const client = useQueryClient();
  const id = useId();
  const [input, setInput] = useState("");
  const [choose, setChoose] = useState(false);
  const term = useDeferredValue(input.trim());
  const selected = Array.isArray(value) ? value : value ? [value] : [];
  const visible = typeof value !== "string" || !value || choose;
  const query = useInfiniteQuery({
    enabled: visible,
    queryKey: [resource, "creation-picker", term],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      api.list(
        resource,
        "",
        {
          name: term || undefined,
          limit: 30,
          offset: pageParam,
          sortBy: "name",
        },
        signal,
      ),
    getNextPageParam: (last, pages) =>
      nextPageOffset(last, pages, (row) => row.id),
  });
  const listed = (query.data?.pages ?? []).flatMap((page) => page.items);
  const items = Array.from(
    new Map(listed.map((row) => [row.id, row])).values(),
  ).filter(
    (row) =>
      isActive(row) &&
      !selected.includes(row.id) &&
      eligible(row as Entities[K]),
  );
  const selectedRow = (row: Entities[K]) => {
    client.setQueryData([resource, row.id], row);
    update(row.id);
    setInput("");
    setChoose(false);
  };
  const change = () => setChoose((searching) => !searching);
  return (
    <fieldset
      className="creation-picker"
      aria-describedby={issue ? `${id}-error` : undefined}
    >
      <legend>{label}</legend>
      {selected.length > 0 && (
        <ul className="creation-selections">
          {selected.map((key) => (
            <li key={key}>
              <ResolvedName resource={resource} recordId={key} />
              {Array.isArray(value) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={tr("creation.removeSelection")}
                  onClick={() => update(key)}
                >
                  <X aria-hidden="true" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="creation-picker-controls">
        {typeof value === "string" && !!value && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={visible}
            aria-controls={`${id}-choices`}
            aria-invalid={!!issue || undefined}
            data-creation-field={visible ? undefined : field}
            onClick={change}
          >
            {visible
              ? tr("creation.closeChoices")
              : tr("creation.changeSelection")}
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={createRelated}>
          <Plus aria-hidden="true" />
          {tr(`creation.${creationLabel[resource]}`)}
        </Button>
      </div>
      {visible && (
        <div
          id={`${id}-choices`}
          className="creation-stack creation-picker-choices"
        >
          <Input
            id={id}
            type="search"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            aria-label={tr("common.searchOptions", { label })}
            aria-required={(required && !selected.length) || undefined}
            aria-invalid={!!issue || undefined}
            aria-describedby={issue ? `${id}-error` : undefined}
            data-creation-field={field}
          />
          {query.isPending && (
            <p role="status" className="creation-hint">
              {tr("creation.loadingChoices")}
            </p>
          )}
          {query.isError && (
            <div role="alert" className="creation-inline">
              <p>{tr("creation.choiceLoadFailed")}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void query.refetch()}
              >
                {tr("common.tryAgain")}
              </Button>
            </div>
          )}
          {!!items.length && (
            <ul className="creation-choice-results">
              {items.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => selectedRow(row as Entities[K])}
                  >
                    <span>{row.name}</span>
                    {"slug" in row && <small>{row.slug}</small>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.isSuccess && !query.isFetching && !items.length && (
            <p role="status" className="creation-hint">
              {tr(
                query.hasNextPage
                  ? "creation.noChoicesOnPage"
                  : "creation.noChoices",
              )}
            </p>
          )}
          {query.hasNextPage && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void query.fetchNextPage()}
              disabled={query.isFetchingNextPage}
            >
              {tr(
                query.isFetchingNextPage
                  ? "creation.loadingChoices"
                  : "creation.loadMore",
              )}
            </Button>
          )}
        </div>
      )}
      <FieldError id={`${id}-error`} issue={issue} />
    </fieldset>
  );
}

function ResolvedName({
  resource,
  recordId,
}: {
  resource: Resource;
  recordId: string;
}) {
  const current = useEntity(resource, recordId);
  if (current.isPending)
    return (
      <span role="status" className="creation-hint">
        {tr("creation.loadingSelection")}
      </span>
    );
  if (current.isError)
    return (
      <span className="creation-inline">
        {tr("creation.selectionLoadFailed")}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void current.refetch()}
        >
          {tr("common.tryAgain")}
        </Button>
      </span>
    );
  return (
    <span>
      {current.data?.name}
      {"slug" in current.data && <small>{current.data.slug}</small>}
      {!isActive(current.data) && (
        <small>{tr("creation.selectionChanged")}</small>
      )}
    </span>
  );
}
