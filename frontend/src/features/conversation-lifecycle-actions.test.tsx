import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi, beforeEach } from "vitest";
import {
  ConversationLifecycleActions,
  ConversationArchiveNotice,
} from "./conversation-lifecycle-actions";
import {
  registerConversationView,
  useArchiveNotice,
} from "./conversation-lifecycle-mutations";
import type {
  ManagedAgentApi,
  ManagedConversation,
} from "@/api/managed-agents";
import { ApiError } from "@/api/types";
import { useChatPanel } from "@/state/chat-panel";
import { setLocalePreference } from "@/i18n";
beforeEach(() => {
  setLocalePreference("en");
  sessionStorage.clear();
  useArchiveNotice.getState().set("", null);
});
const conversation = {
  id: "c",
  title: "My conversation",
  version: 1,
  archivedAt: "2026-11-30T12:00:00Z",
} as ManagedConversation;
it("requires confirmation before deleting an archived conversation", async () => {
  const deleteConversation = vi
    .fn()
    .mockResolvedValue({ id: "c", version: 2, deletedAt: "now" });
  const api = {
    scope: "test",
    archiveAvailable: vi.fn().mockResolvedValue(true),
    deleteConversation,
    conversation: vi
      .fn()
      .mockRejectedValue(new ApiError(404, "not_found", "Missing")),
    archiveConversation: vi.fn(),
  } as unknown as ManagedAgentApi;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ConversationLifecycleActions api={api} conversation={conversation} />
    </QueryClientProvider>,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Delete conversation" }),
  );
  expect(deleteConversation).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("button", { name: "Confirm deletion" })).toBeNull();
  expect(deleteConversation).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Delete conversation" }));
  expect(
    screen.getByText(/session in Codex and files on disk will not be deleted/i),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Confirm deletion" }));
  await waitFor(() => expect(deleteConversation).toHaveBeenCalledOnce());
});
it("does not offer lifecycle actions without the backend capability", async () => {
  const archiveAvailable = vi.fn().mockResolvedValue(false);
  const api = {
    scope: "old",
    archiveAvailable,
    archiveConversation: vi.fn(),
  } as unknown as ManagedAgentApi;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ConversationLifecycleActions api={api} conversation={conversation} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(archiveAvailable).toHaveBeenCalled());
  expect(
    screen.queryByRole("button", { name: "Delete conversation" }),
  ).toBeNull();
});

it("keeps a draft on failure, clears it after confirmed archive, and supports Undo", async () => {
  useChatPanel.getState().openConversation("team", "c");
  const archived = vi.fn(() => useChatPanel.getState().setConversation(null));
  const unregister = registerConversationView("draft-test", "c", {
    hasDraft: () => true,
    archived,
  });
  const archiveConversation = vi
    .fn()
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(conversation);
  const restoreConversation = vi
    .fn()
    .mockResolvedValue({ ...conversation, archivedAt: null });
  const api = {
    scope: "draft-test",
    archiveAvailable: vi.fn().mockResolvedValue(true),
    archiveConversation,
    restoreConversation,
    conversation: vi
      .fn()
      .mockResolvedValueOnce(conversation)
      .mockResolvedValue({ ...conversation, archivedAt: null }),
  } as unknown as ManagedAgentApi;
  try {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ConversationLifecycleActions
          api={api}
          conversation={{ ...conversation, archivedAt: null }}
        />
        <ConversationArchiveNotice api={api} />
      </QueryClientProvider>,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Archive conversation" }),
    );
    expect(archiveConversation).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Archive conversation" }),
    );
    await within(dialog).findByText("Offline");
    expect(archived).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Archive conversation" }),
    );
    await waitFor(() => expect(archived).toHaveBeenCalledOnce());
    expect(useChatPanel.getState().freshConversation).toBe(true);
    expect(archiveConversation.mock.calls[1]).toEqual(
      archiveConversation.mock.calls[0],
    );
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(restoreConversation).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  } finally {
    unregister();
  }
});

it("keeps the live view when archive replay was later restored", async () => {
  const archived = vi.fn();
  const unregister = registerConversationView("replay", "c", {
    hasDraft: () => false,
    archived,
  });
  const api = {
    scope: "replay",
    archiveAvailable: vi.fn().mockResolvedValue(true),
    archiveConversation: vi.fn().mockResolvedValue(conversation),
    conversation: vi
      .fn()
      .mockResolvedValue({ ...conversation, archivedAt: null, version: 8 }),
  } as unknown as ManagedAgentApi;
  try {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ConversationLifecycleActions
          api={api}
          conversation={{ ...conversation, archivedAt: null }}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Archive conversation" }),
    );
    await waitFor(() => expect(api.conversation).toHaveBeenCalled());
    expect(archived).not.toHaveBeenCalled();
  } finally {
    unregister();
  }
});
