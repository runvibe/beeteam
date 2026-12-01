import { expect, it } from "vitest";
import type { BeeApi, Page, Status } from "@/api/types";
import type { BoardCard } from "@/api/notes";
import { enumeration } from "./data";
function page<T>(items: T[], offset: number, total: number): Page<T> {
  const next = offset + items.length;
  return {
    items,
    offset,
    total,
    limit: items.length,
    hasMore: next < total,
    nextOffset: next < total ? next : null,
  };
}
it("enumerates 1000 summaries with bounded workers, retries a failed page, and preserves first composition", async () => {
  let active = 0,
    max = 0,
    fail = true,
    first = 0;
  const api = {
    list: async (_: string, __: string, { offset }: { offset: number }) =>
      page(
        Array.from(
          { length: 5 },
          (_, i) => ({ id: String(offset + i) }) as Status,
        ),
        offset,
        10,
      ),
    notes: {
      listBoardCards: async (
        _: string,
        { statusId, offset }: { statusId: string; offset: number },
      ) => {
        active++;
        max = Math.max(active, max);
        await Promise.resolve();
        active--;
        if (statusId === "0" && offset === 0) first++;
        if (statusId === "0" && offset === 50 && fail) {
          fail = false;
          throw Error("page failed");
        }
        return page(
          Array.from(
            { length: 50 },
            (_, i) =>
              ({
                kind: "note",
                note: { id: statusId + "-" + (offset + i) },
              }) as BoardCard,
          ),
          offset,
          100,
        );
      },
    },
  } as unknown as BeeApi;
  const load = enumeration(api, "board"),
    signal = new AbortController().signal;
  await expect(load(signal, () => {})).rejects.toThrow("page failed");
  const result = await load(signal, () => {});
  expect(result.cards).toHaveLength(1000);
  expect(result.statuses).toHaveLength(10);
  expect(max).toBe(4);
  expect(first).toBe(1);
  const aborted = new AbortController();
  aborted.abort();
  await expect(
    enumeration(api, "board")(aborted.signal, () => {}),
  ).rejects.toThrow();
});
