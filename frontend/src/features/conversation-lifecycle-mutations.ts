import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { create } from "zustand";
import type {
  ManagedAgentApi,
  ManagedConversation,
} from "@/api/managed-agents";
import { ApiError } from "@/api/types";
import { useChatPanel } from "@/state/chat-panel";
import { isDefinitiveManagedFailure } from "./managed-idempotency";

export type LifecycleAction = "archive" | "restore" | "delete";
type Pending = { key: string; version: number; uncertain: boolean };
const inFlight = new Map<string, Promise<unknown>>();
export async function performConversationLifecycle(
  api: ManagedAgentApi,
  action: LifecycleAction,
  conversation: ManagedConversation,
) {
  const storageKey = `beeteam:conversation-lifecycle:${api.scope}:${conversation.id}:${action}`;
  const ongoing = inFlight.get(storageKey);
  if (ongoing) return ongoing;
  const saved = sessionStorage.getItem(storageKey);
  const identity: Pending = saved
    ? JSON.parse(saved)
    : {
        key: crypto.randomUUID(),
        version: conversation.version,
        uncertain: false,
      };
  // Persist before submission so a remount uses the original preconditions.
  sessionStorage.setItem(storageKey, JSON.stringify(identity));
  const run = (async () => {
    try {
      const method =
        action === "archive"
          ? api.archiveConversation
          : action === "restore"
            ? api.restoreConversation
            : api.deleteConversation;
      const result = await method(
        conversation.id,
        identity.version,
        identity.key,
      );
      sessionStorage.removeItem(storageKey);
      return result;
    } catch (error) {
      if (
        isDefinitiveManagedFailure(error, identity.uncertain) ||
        (error instanceof ApiError && error.code === "version_conflict")
      )
        sessionStorage.removeItem(storageKey);
      else
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({ ...identity, uncertain: true }),
        );
      throw error;
    } finally {
      inFlight.delete(storageKey);
    }
  })();
  inFlight.set(storageKey, run);
  return run;
}

type View = { hasDraft: () => boolean; archived: () => void };
const views = new Map<string, Set<View>>();
export function registerConversationView(
  scope: string,
  id: string,
  view: View,
) {
  const key = `${scope}:${id}`;
  const set = views.get(key) ?? new Set<View>();
  set.add(view);
  views.set(key, set);
  return () => {
    set.delete(view);
    if (!set.size) views.delete(key);
  };
}
export const conversationHasDraft = (scope: string, id: string) =>
  [...(views.get(`${scope}:${id}`) ?? [])].some((v) => v.hasDraft());
export const useArchiveNotice = create<{
  scope: string;
  conversation: ManagedConversation | null;
  set: (scope: string, conversation: ManagedConversation | null) => void;
}>((set) => ({
  scope: "",
  conversation: null,
  set: (scope, conversation) => set({ scope, conversation }),
}));

export function useArchiveCapability(api: ManagedAgentApi) {
  return (
    useQuery({
      queryKey: ["conversation-archive-capability", api.scope],
      queryFn: () => api.archiveAvailable(),
      enabled: typeof api.archiveAvailable === "function",
      retry: false,
      staleTime: 60000,
    }).data === true
  );
}

async function refresh(client: QueryClient) {
  await client.invalidateQueries({
    predicate: (q) =>
      String(q.queryKey[0]).startsWith("managed-") ||
      q.queryKey[0] === "archived-conversations",
  });
}
export function useConversationLifecycle(api: ManagedAgentApi) {
  const client = useQueryClient();
  return async (action: LifecycleAction, conversation: ManagedConversation) => {
    await performConversationLifecycle(api, action, conversation);
    // Replays describe a past outcome. Re-read before changing a live view or draft.
    let current: ManagedConversation | null = null;
    try {
      current = await api.conversation(conversation.id);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
    const panel = useChatPanel.getState();
    const wasSelected = panel.conversationId === conversation.id;
    if (!current || current.archivedAt) {
      for (const view of views.get(`${api.scope}:${conversation.id}`) ?? [])
        view.archived();
      if (wasSelected) panel.startNewSession(panel.teamId);
      client.removeQueries({
        queryKey: ["managed-conversation", conversation.id],
      });
    }
    await refresh(client);
    useArchiveNotice
      .getState()
      .set(
        api.scope,
        action === "archive" && current?.archivedAt && !current.deletedAt
          ? current
          : null,
      );
  };
}
