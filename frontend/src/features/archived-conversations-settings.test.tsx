import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import type {
  ManagedAgentApi,
  ManagedConversation,
} from "@/api/managed-agents";
import { ArchivedConversationList } from "./archived-conversations-settings";
import { setLocalePreference } from "@/i18n";
vi.mock("./use-session-names", () => ({
  useSessionNames: () => ({
    agent: () => "Archived agent",
    team: () => "Old team",
  }),
}));
vi.mock("./managed-agent-chat-parts", () => ({
  ChatMessage: ({ message }: { message: { content: string } }) => (
    <article>{message.content}</article>
  ),
}));
beforeEach(() => {
  setLocalePreference("en");
  sessionStorage.clear();
});
const row = {
  id: "c1",
  agentId: "a1",
  teamId: null,
  title: "Direct archived chat",
  archivedAt: "2026-11-30T12:00:00Z",
  version: 3,
} as ManagedConversation;
function show(api: ManagedAgentApi) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ArchivedConversationList api={api} />
    </QueryClientProvider>,
  );
}
it("paginates and opens archived history without a composer or file recovery", async () => {
  const api = {
    scope: "test",
    archivedConversations: vi
      .fn()
      .mockResolvedValueOnce({ items: [row], nextCursor: "page2" })
      .mockResolvedValue({
        items: [row, { ...row, id: "c2", title: "Second chat" }],
        nextCursor: null,
      }),
    messages: vi
      .fn()
      .mockResolvedValue({
        items: [{ id: "m1", content: "Saved text" }],
        nextCursor: null,
      }),
  } as unknown as ManagedAgentApi;
  show(api);
  expect(await screen.findByText(/Archived agent/)).toBeTruthy();
  fireEvent.click(
    await screen.findByRole("button", { name: "Load more sessions" }),
  );
  expect(
    await screen.findByRole("button", { name: "Second chat" }),
  ).toBeTruthy();
  expect(
    screen.getAllByRole("button", { name: "Direct archived chat" }),
  ).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Direct archived chat" }));
  expect(await screen.findByText("Saved text")).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Back to archived conversations" }));
  expect(screen.getByRole("button", { name: "Second chat" })).toBeTruthy();
  expect(api.messages).toHaveBeenCalledWith("c1", undefined);
});
it("keeps a failed list retryable and shows the empty state", async () => {
  const archivedConversations = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ items: [], nextCursor: null });
  show({ scope: "retry", archivedConversations } as unknown as ManagedAgentApi);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(screen.getByText("No archived conversations.")).toBeTruthy(),
  );
});
