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
