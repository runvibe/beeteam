import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useApi } from "@/api/context";
import type {
  ManagedAgentApi,
  ManagedConversation,
} from "@/api/managed-agents";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Failure } from "@/components/shared";
import { RelativeTime } from "@/components/relative-time";
import { t, useLocale } from "@/i18n";
import { ConversationLifecycleActions } from "./conversation-lifecycle-actions";
import { useArchiveCapability } from "./conversation-lifecycle-mutations";
import { useSessionNames } from "./use-session-names";
import { ChatMessage } from "./managed-agent-chat-parts";
import "./archived-conversations.css";

export function ArchivedConversationsSettings() {
  const { managedAgents } = useApi();
  if (
    !managedAgents ||
    typeof managedAgents.archivedConversations !== "function"
  )
    return null;
  return <ArchiveSettings api={managedAgents} />;
}
function ArchiveSettings({ api }: { api: ManagedAgentApi }) {
  useLocale();
  const supported = useArchiveCapability(api);
  const [open, setOpen] = useState(false);
  if (!supported) return null;
  return (
    <section className="detail-section">
      <h3>{t("settings.archivedConversations")}</h3>
      <p className="small-note">{t("settings.archivedConversationsHelp")}</p>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {t("settings.manageArchivedConversations")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="archived-conversations-dialog">
          <DialogHeader>
            <DialogTitle>{t("settings.archivedConversations")}</DialogTitle>
            <DialogDescription>
              {t("settings.archivedConversationsHelp")}
            </DialogDescription>
          </DialogHeader>
          {open && <ArchivedConversationList api={api} />}
        </DialogContent>
      </Dialog>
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
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent className="archived-conversations-dialog">
          <DialogHeader>
            <DialogTitle>{selected?.title}</DialogTitle>
            <DialogDescription>
              {t("settings.archivedReadOnly")}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <ArchivedConversationHistory
              key={selected.id}
              api={api}
              conversation={selected}
            />
          )}
        </DialogContent>
      </Dialog>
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
