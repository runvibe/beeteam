import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useApi } from "@/api/context";
import type {
  ManagedAgentApi,
  ManagedConversation,
} from "@/api/managed-agents";
import { Button } from "@/components/ui/button";
import { Failure } from "@/components/shared";
import { RelativeTime } from "@/components/relative-time";
import { t, useLocale } from "@/i18n";
import { ConversationLifecycleActions } from "./conversation-lifecycle-actions";
import { useSessionNames } from "./use-session-names";
import { ChatMessage } from "./managed-agent-chat-parts";
import "./archived-conversations.css";

export function ArchivedConversationsSettings() {
  useLocale();
  const { managedAgents } = useApi();
  if (
    !managedAgents ||
    typeof managedAgents.archivedConversations !== "function"
  )
    return <p className="small-note">{t("settings.archiveUnavailable")}</p>;
  return <ArchiveSettings api={managedAgents} />;
}
function ArchiveSettings({ api }: { api: ManagedAgentApi }) {
  useLocale();
  const capability = useQuery({
    queryKey: ["conversation-archive-capability", api.scope],
    queryFn: () => api.archiveAvailable(),
    enabled: typeof api.archiveAvailable === "function",
    retry: false,
    staleTime: 60000,
  });
  if (capability.isLoading) return <p role="status">{t("sessions.loading")}</p>;
  if (capability.isError)
    return (
      <>
        <Failure error={capability.error} />
        <Button onClick={() => void capability.refetch()}>
          {t("sessions.retry")}
        </Button>
      </>
    );
  if (!capability.data)
    return <p className="small-note">{t("settings.archiveUnavailable")}</p>;
  return (
    <section className="detail-section">
      <p className="small-note">{t("settings.archivedConversationsHelp")}</p>
      <ArchivedConversationList api={api} />
    </section>
  );
}
export function ArchivedConversationList({ api }: { api: ManagedAgentApi }) {
  useLocale();
  const [selected, setSelected] = useState<ManagedConversation | null>(null);
  const query = useInfiniteQuery({
    queryKey: ["archived-conversations", api.scope],
    queryFn: ({ pageParam }) =>
      api.archivedConversations({ cursor: pageParam, limit: 50 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  });
  const items = (query.data?.pages.flatMap((p) => p.items) ?? []).filter(
    (r, i, all) => all.findIndex((x) => x.id === r.id) === i,
  );
  const names = useSessionNames(items, { agents: [], teams: [], boards: [] });
  if (selected)
    return (
      <section className="archived-history-page">
        <Button variant="ghost" onClick={() => setSelected(null)}>
          {t("settings.backToArchived")}
        </Button>
        <h2>{selected.title}</h2>
        <p className="small-note">{t("settings.archivedReadOnly")}</p>
        <ArchivedConversationHistory
          key={selected.id}
          api={api}
          conversation={selected}
        />
      </section>
    );
  return (
    <>
      <div className="archived-conversations-list">
        {query.isPending && <p role="status">{t("sessions.loading")}</p>}
        {query.isError && (
          <>
            <Failure error={query.error} />
            <Button onClick={() => void query.refetch()}>
              {t("sessions.retry")}
            </Button>
          </>
        )}
        {query.isSuccess && !items.length && (
          <p>{t("settings.noArchivedConversations")}</p>
        )}
        {items.map((row) => (
          <article key={row.id} className="archived-conversation-row">
            <Button
              variant="ghost"
              className="archived-conversation-title"
              onClick={() => setSelected(row)}
            >
              {row.title}
            </Button>
            <p className="small-note">
              {names.agent(row.agentId)}
              {row.teamId ? ` · ${names.team(row.teamId)}` : ""} ·{" "}
              <RelativeTime value={row.archivedAt!} />
            </p>
            <div className="archived-conversation-actions">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelected(row)}
              >
                {t("settings.viewConversation")}
              </Button>
              <ConversationLifecycleActions
                api={api}
                conversation={row}
                onChanged={() => setSelected(null)}
              />
            </div>
          </article>
        ))}
        {query.hasNextPage && (
          <Button
            variant="outline"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t("sessions.loadMore")}
          </Button>
        )}
      </div>
    </>
  );
}
function ArchivedConversationHistory({
  api,
  conversation,
}: {
  api: ManagedAgentApi;
  conversation: ManagedConversation;
}) {
  const query = useInfiniteQuery({
    queryKey: ["managed-archived-history", api.scope, conversation.id],
    queryFn: ({ pageParam }) => api.messages(conversation.id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  });
  const messages = [...(query.data?.pages ?? [])]
    .reverse()
    .flatMap((p) => p.items)
    .filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i);
  return (
    <div className="archived-conversations-list">
      {query.isPending && <p role="status">{t("sessions.loading")}</p>}
      {query.isError && (
        <>
          <Failure error={query.error} />
          <Button onClick={() => void query.refetch()}>
            {t("sessions.retry")}
          </Button>
        </>
      )}
      {query.hasNextPage && (
        <Button
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t("managed.older")}
        </Button>
      )}
      {messages.map((message) => (
        <ChatMessage key={message.id} message={message} />
      ))}
      {query.isSuccess && !messages.length && <p>{t("managed.noHistory")}</p>}
    </div>
  );
}
