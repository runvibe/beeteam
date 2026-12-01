import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { objectRegistry, pickBinding } from "./object-registry";
import { ObjectToolbar } from "./object-toolbar";
import { ObjectController } from "./object-controller";
import { defaultObjectStyle, type ObjectBuffer } from "./types";
import { setLocalePreference } from "@/i18n";
afterEach(cleanup);
const frame = { x: 0, y: 0, w: 240, h: 180, z: 100 };
it("uses converted text aliases only for existing bindings, never new port picks", () => {
  const registry = objectRegistry(
    new Map([["note", { kind: "note", note: { title: "Note" } } as never]]),
    { note: frame },
    ["note"],
    [{ id: "text", convertedNoteId: "note" } as never],
    [],
    true,
  );
  expect(registry.resolve({ kind: "text", id: "text" }).frame).toEqual(frame);
  expect((pickBinding({ x: 240, y: 90 }, registry, 1) as any).target.kind).toBe(
    "note",
  );
});
it.each(["filtered", "loading", "unavailable"])(
  "does not label a %s binding as a free point",
  (state) => {
    setLocalePreference("en");
    const buffer: ObjectBuffer = {
      kind: "connector",
      geometry: {
        start: {
          kind: "bound",
          target: { kind: "note", id: "target" },
          anchor: { side: "right", offset: 0.5 },
          fallback: { x: 0, y: 0 },
        },
        end: { kind: "free", point: { x: 120, y: 120 } },
        route: "straight",
        z: 0,
      },
      style: defaultObjectStyle,
    };
    const c = new ObjectController(
      "board",
      "draft",
      {} as never,
      { save: async () => {}, remove: async () => {} },
      buffer,
    );
    render(
      <ObjectToolbar
        controller={c}
        session={{ history: { busy: false }, summaries: () => [] } as never}
        registry={{ entries: [], resolve: () => ({ state }) } as never}
        readOnly={false}
        onContinue={() => {}}
      />,
    );
    expect(
      (screen.getAllByLabelText("Target")[0] as HTMLSelectElement)
        .selectedOptions[0].value,
    ).toBe("target");
  },
);
it("brings an object above cards, texts and unopened graphical objects", () => {
  setLocalePreference("en");
  const buffer: ObjectBuffer = {
    kind: "shape",
    geometry: { frame: { ...frame, z: 1 }, shape: "rectangle" },
    style: defaultObjectStyle,
  };
  const c = new ObjectController(
    "board",
    "draft",
    {} as never,
    { save: async () => {}, remove: async () => {} },
    buffer,
  );
  const registry = objectRegistry(
    new Map(),
    { card: frame },
    [],
    [{ id: "text", frame: { ...frame, z: 500 } } as never],
    [
      {
        ...buffer,
        id: "remote",
        geometry: { ...buffer.geometry, frame: { ...frame, z: 900 } },
      } as never,
    ],
    true,
  );
  const edit = vi.fn();
  render(
    <ObjectToolbar
      controller={c}
      session={{ history: { busy: false }, edit, summaries: () => [] } as never}
      registry={registry}
      readOnly={false}
      onContinue={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Bring forward" }));
  expect(edit.mock.calls[0][1].geometry.frame.z).toBe(901);
});
