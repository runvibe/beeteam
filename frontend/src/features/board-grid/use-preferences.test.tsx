import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { preferenceStore } from "@/state/board-view-preferences";
import { apply, initial, type Operation } from "./order";
import { usePreferences } from "./use-preferences";
vi.mock("@/state/board-view-preferences", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/state/board-view-preferences")>()),
  preferenceStore: vi.fn(),
}));
it("keeps an unsaved board layout through a detail visit until retry, then reloads clean state", async () => {
  let saved = initial(),
    healthy = false,
    writeCount = 0;
  vi.mocked(preferenceStore).mockImplementation(() => ({
    execute: async (op?: Operation) => {
      if (op) {
        writeCount++;
        if (!healthy) throw Error("storage");
        saved = apply(saved, op);
      }
      return saved;
    },
  }));
  const open = () => renderHook(() => usePreferences("board-recovery"));
  const first = open();
  await waitFor(() => expect(first.result.current.ready).toBe(true));
  act(() => first.result.current.act({ type: "select", view: "grid" }));
  await waitFor(() => expect(first.result.current.error).toBe(true));
  first.unmount();
  healthy = true;
  window.__BEE_LOCAL_DRAFT_SCOPE__ = "another-profile";
  const other = open();
  try {
    await waitFor(() => expect(other.result.current.ready).toBe(true));
    expect(other.result.current.value.selectedView).toBe("kanban");
  } finally {
    other.unmount();
    delete window.__BEE_LOCAL_DRAFT_SCOPE__;
  }
  const returned = open();
  expect(returned.result.current.value.selectedView).toBe("grid");
  expect(returned.result.current.error).toBe(true);
  expect(writeCount).toBe(1);
  await act(async () => {
    await returned.result.current.retry();
  });
  expect(saved.selectedView).toBe("grid");
  expect(returned.result.current.error).toBe(false);
  returned.unmount();
  saved = apply(saved, { type: "select", view: "kanban" });
  const reopened = open();
  await waitFor(() => expect(reopened.result.current.ready).toBe(true));
  expect(reopened.result.current.value.selectedView).toBe("kanban");
});
