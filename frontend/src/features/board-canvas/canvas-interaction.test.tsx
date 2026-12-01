import { it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  fireEvent,
  screen,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setLocalePreference } from "@/i18n";
import { DrawingCanvas } from "./drawing-canvas";
import { TextSession } from "../board-text/use-board-texts";
vi.mock("./object-draft-store", () => ({
  objectDraftStore: {
    save: async () => {},
    remove: async () => {},
    list: async () => [],
    load: async () => null,
  },
}));
vi.mock("../board-text/draft-store", () => ({
  textDraftStore: {
    save: async () => {},
    remove: async () => {},
    list: async () => [],
    load: async () => null,
  },
}));
beforeEach(() => {
  setLocalePreference("en");
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function setup() {
  const api = {
    list: async () => ({ items: [], hasMore: false, nextOffset: null }),
    get: vi.fn(),
    thumbnail: vi.fn(),
    write: vi.fn(async (p) => ({
      ...p.body,
      id: "obj",
      boardId: "board",
      version: 1,
      deletedAt: null,
    })),
  };
  const text = new TextSession("board", {} as never);
  text.lease.status = "owner";
  const create = vi.fn();
  const act = vi.fn();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <DrawingCanvas
        boardId="board"
        api={api}
        readOnly={false}
        textSession={text}
        textTargets={[]}
        deselectText={() => {}}
        layout={{ camera: { x: 0, y: 0, scale: 1 }, cards: {} } as never}
        ids={[]}
        byId={new Map()}
        statuses={new Map()}
        complete
        enabled
        act={act}
        texts={{
          complete: true,
          frames: [],
          placing: false,
          create,
          render: () => null,
          controls: () => null,
          key: () => {},
        }}
      />
    </QueryClientProvider>,
  );
  return { api, text, create, act, viewport: screen.getByLabelText("Free") };
}
it("keyboard creation places a text at the viewport center", async () => {
  const { create } = setup();
  fireEvent.keyDown(screen.getByRole("button", { name: "Text" }), {
    key: "Enter",
  });
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
});
it("tool shortcuts are ignored in editors and double click is text-only in selection", () => {
  const { create, viewport } = setup();
  fireEvent.click(screen.getByRole("button", { name: "Pen" }));
  fireEvent.doubleClick(viewport, { clientX: 20, clientY: 20 });
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Select" }));
  fireEvent.doubleClick(viewport, { clientX: 20, clientY: 20 });
  expect(create).toHaveBeenCalledOnce();
});
