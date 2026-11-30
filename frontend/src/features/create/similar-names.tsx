import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/api/context";
import { t as tr } from "@/i18n";
import type { Fields } from "./creation-fields";

export function SimilarNames({ fields }: { fields: Fields }) {
  const api = useApi();
  const name = (
    "name" in fields ? fields.name : "title" in fields ? fields.title : ""
  ).trim();
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(name), 300);
    return () => clearTimeout(timer);
  }, [name]);
  const resource = fields.kind === "note" ? null : (`${fields.kind}s` as const);
  const scope = fields.kind === "task" ? fields.boardId : "";
  const query = useQuery({
    queryKey: [resource, "creation-name-match", scope, term],
    enabled:
      !!resource &&
      !!term &&
      [...term].length <= 200 &&
      (resource !== "tasks" || !!scope),
    queryFn: ({ signal }) => {
      if (!resource) return [];
      if (resource === "tasks")
        return api
          .list(
            "tasks",
            scope,
            { title: term, archived: false, limit: 10 },
            signal,
          )
          .then(({ items }) => items.map((task) => task.title));
      return api
        .list(resource, "", { name: term, limit: 10 }, signal)
        .then(({ items }) => items.map((item) => item.name));
    },
  });
  const matching =
    name === term &&
    query.data?.find(
      (label) => label.trim().toLowerCase() === term.toLowerCase(),
    );
  return matching ? (
    <p className="creation-hint" role="status">
      {tr("creation.similarName", { name: matching })}
    </p>
  ) : null;
}
