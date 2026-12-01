import { defaultObjectStyle, type ObjectSummary } from "./types";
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
  vi.stubGlobal(
    "PointerEvent",
    class extends MouseEvent {
      pointerId: number;
      pointerType: string;
      pressure: number;
      constructor(type: string, options: any = {}) {
        super(type, options);
        this.pointerId = options.pointerId ?? 1;
        this.pointerType = options.pointerType ?? "mouse";
        this.pressure = 0.5;
      }
    },
  );
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function setup(filtered = false) {
  const api = {
    list: async () => ({
      items: filtered
        ? [
            {
              id: "connector",
              boardId: "board",
              version: 1,
              deletedAt: null,
              previewTruncated: false,
              kind: "connector",
              geometry: {
                start: {
                  kind: "bound",
                  target: { kind: "note", id: "note" },
                  anchor: { side: "right", offset: 0.5 },
                  fallback: { x: 0, y: 0 },
                },
                end: { kind: "free", point: { x: 120, y: 120 } },
                route: "straight",
                z: 0,
              },
              style: defaultObjectStyle,
            } as ObjectSummary,
          ]
        : [],
      hasMore: false,
      nextOffset: null,
    }),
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
        layout={
          {
            camera: { x: 0, y: 0, scale: 1 },
            cards: filtered
              ? { note: { x: 0, y: 0, w: 240, h: 180, z: 0 } }
              : {},
          } as never
        }
        ids={[]}
        byId={
          filtered
            ? new Map([
                [
                  "note",
                  { kind: "note", note: { title: "Filtered note" } } as never,
                ],
              ])
            : new Map()
        }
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

it.each(["a", "textarea", "contenteditable"])(
  "does not capture %s while drawing",
  (tag) => {
    const { viewport } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Pen" }));
    const element = document.createElement(
      tag === "contenteditable" ? "div" : tag,
    );
    if (tag === "contenteditable")
      element.setAttribute("contenteditable", "true");
    viewport.append(element);
    fireEvent.pointerDown(element, {
      pointerId: 1,
      button: 0,
      clientX: 10,
      clientY: 10,
    });
    expect(Element.prototype.setPointerCapture).not.toHaveBeenCalled();
  },
);
it("keeps pen active after a completed stroke and implements O, R and L shortcuts", async () => {
  const { viewport, api } = setup();
  fireEvent.click(screen.getByRole("button", { name: "Pen" }));
  fireEvent.pointerDown(viewport, {
    pointerId: 1,
    button: 0,
    clientX: 20,
    clientY: 20,
  });
  fireEvent.pointerMove(viewport, { pointerId: 1, clientX: 50, clientY: 50 });
  fireEvent.pointerUp(viewport, { pointerId: 1, clientX: 50, clientY: 50 });
  await waitFor(() => expect(api.write).toHaveBeenCalled());
  expect(screen.getByRole("button", { name: "Pen" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.keyDown(viewport, { key: "o" });
  expect(screen.getByRole("combobox", { name: "Shape" })).toHaveValue(
    "ellipse",
  );
  fireEvent.keyDown(viewport, { key: "r" });
  expect(screen.getByRole("combobox", { name: "Shape" })).toHaveValue(
    "rectangle",
  );
  fireEvent.keyDown(viewport, { key: "l" });
  expect(screen.getByRole("button", { name: "Arrow" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
it.each(["Shape", "Arrow", "Connector"])(
  "keeps %s active for consecutive drawings until Escape",
  async (name) => {
    const { viewport, api } = setup();
    fireEvent.click(screen.getByRole("button", { name }));
    for (const x of [20, 200]) {
      fireEvent.pointerDown(viewport, { pointerId: 1, button: 0, clientX: x, clientY: 20 });
      fireEvent.pointerMove(viewport, { pointerId: 1, clientX: x + 60, clientY: 80 });
      fireEvent.pointerUp(viewport, { pointerId: 1, clientX: x + 60, clientY: 80 });
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
    }
    await waitFor(() => expect(api.write).toHaveBeenCalledTimes(2));
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");
  },
);
it("two fingers cancel the active pen before pointercancel without publishing a partial stroke", async () => {
  const { viewport, api } = setup();
  fireEvent.click(screen.getByRole("button", { name: "Pen" }));
  fireEvent.pointerDown(viewport, {
    pointerId: 1,
    pointerType: "pen",
    button: 0,
    clientX: 20,
    clientY: 20,
  });
  fireEvent.pointerMove(viewport, {
    pointerId: 1,
    pointerType: "pen",
    clientX: 50,
    clientY: 50,
  });
  fireEvent.pointerDown(viewport, {
    pointerId: 2,
    pointerType: "touch",
    clientX: 20,
    clientY: 20,
  });
  fireEvent.pointerDown(viewport, {
    pointerId: 3,
    pointerType: "touch",
    clientX: 60,
    clientY: 60,
  });
  fireEvent.pointerCancel(viewport, { pointerId: 1, pointerType: "pen" });
  fireEvent.pointerUp(viewport, { pointerId: 2, pointerType: "touch" });
  fireEvent.pointerUp(viewport, { pointerId: 3, pointerType: "touch" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(api.write).not.toHaveBeenCalled();
});

it("reports filtered connectors on the same render that resolves their targets", async () => {
  setup(true);
  await waitFor(() =>
    expect(
      screen.getByText("1 connector hidden by filters."),
    ).toBeInTheDocument(),
  );
  expect(document.querySelector("[data-canvas-object]")).toBeNull();
});
