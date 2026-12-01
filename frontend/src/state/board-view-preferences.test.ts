import { beforeEach, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { preferenceStore } from "./board-view-preferences";
const a = "00000000-0000-7000-8000-000000000001",
  b = "00000000-0000-7000-8000-000000000002";
beforeEach(() => vi.stubGlobal("indexedDB", new IDBFactory()));
it("serializes independent operations across connections and isolates scopes", async () => {
  const one = preferenceStore(a, "one"),
    two = preferenceStore(a, "one");
  await Promise.all([
    one.execute({ type: "reconcile", ids: [a, b] }),
    two.execute({ type: "resize", id: b, size: "large" }),
    one.execute({ type: "select", view: "grid" }),
  ]);
  const p = await preferenceStore(a, "one").execute();
  expect(p).toMatchObject({
    orderedCardIds: [a, b],
    sizeByCardId: { [b]: "large" },
    selectedView: "grid",
    revision: 3,
  });
  expect((await preferenceStore(a, "two").execute()).revision).toBe(0);
});
const base = {
  schemaVersion: 3,
  revision: 1,
  selectedView: "kanban",
  gridMode: "auto",
  orderedCardIds: [a],
  sizeByCardId: {},
  layoutsByColumns: {},
};
const item = { id: a, x: 0, y: 0, w: 1, h: 8 };
it.each([
  [
    "future schema",
    { schemaVersion: 4, future: "payload" },
    "layout_schema_unsupported",
  ],
  [
    "extra variant field",
    {
      ...base,
      layoutsByColumns: { "1": { columns: 1, items: [item], unknown: true } },
    },
    "invalid_layout",
  ],
  [
    "extra item field",
    {
      ...base,
      layoutsByColumns: {
        "1": { columns: 1, items: [{ ...item, unknown: true }] },
      },
    },
    "invalid_layout",
  ],
  ["explicit null canvas", { ...base, freeLayout: null }, "invalid_layout"],
] as const)(
  "preserves %s on load and mutation",
  async (_name, stored, error) => {
    const store = preferenceStore(a, "one");
    await store.execute();
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("beeteam-board-layouts");
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise<void>((resolve) => {
      const tx = db.transaction("layouts", "readwrite");
      tx.objectStore("layouts").put(stored, ["one", a]);
      tx.oncomplete = () => resolve();
    });
    await expect(store.execute()).rejects.toThrow(error);
    await expect(
      store.execute({ type: "select", view: "grid" }),
    ).rejects.toThrow(error);
    const read = db
      .transaction("layouts")
      .objectStore("layouts")
      .get(["one", a]);
    await new Promise<void>((resolve) => {
      read.onsuccess = () => resolve();
    });
    expect(read.result).toEqual(stored);
    db.close();
  },
);

it("serializes competing Free card and camera edits across board connections", async () => {
  const one = preferenceStore(a, "race"),
    two = preferenceStore(a, "race");
  await one.execute({
    type: "setGridMode",
    mode: "free",
    activeIds: [a, b],
    columns: 2,
    width: 600,
  });
  const camera = { x: -35, y: 55, scale: 1.5 };
  await Promise.all([
    one.execute({ type: "setFreeCamera", camera }),
    two.execute({ type: "moveFreeCard", id: b, x: -75, y: 85 }),
  ]);
  expect(await two.execute()).toMatchObject({
    schemaVersion: 3,
    revision: 3,
    freeLayout: { camera, cards: { [b]: { x: -75, y: 85 } } },
  });
});
