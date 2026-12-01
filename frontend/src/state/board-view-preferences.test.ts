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
it("rejects future schemas on load and mutation and preserves the stored value", async () => {
  const store = preferenceStore(a, "one");
  await store.execute();
  const db = await new Promise<IDBDatabase>((resolve) => {
    const req = indexedDB.open("beeteam-board-layouts");
    req.onsuccess = () => resolve(req.result);
  });
  const future = { schemaVersion: 4, future: "payload" };
  await new Promise<void>((resolve) => {
    const tx = db.transaction("layouts", "readwrite");
    tx.objectStore("layouts").put(future, ["one", a]);
    tx.oncomplete = () => resolve();
  });
  await expect(store.execute()).rejects.toThrow("layout_schema_unsupported");
  await expect(store.execute({ type: "select", view: "grid" })).rejects.toThrow(
    "layout_schema_unsupported",
  );
  const read = db.transaction("layouts").objectStore("layouts").get(["one", a]);
  await new Promise<void>((resolve) => {
    read.onsuccess = () => resolve();
  });
  expect(read.result).toEqual(future);
  db.close();
});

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
