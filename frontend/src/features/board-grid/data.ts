import type { BoardCard } from "@/api/notes";
import type { BeeApi, Filters, Page, Status } from "@/api/types";
export const entity = (c: BoardCard) => (c.kind === "task" ? c.task : c.note);
export type Kind = "all" | "task" | "note";
export interface Collection {
  statuses: Status[];
  cards: BoardCard[];
}
export function matches(c: BoardCard, f: Filters, kind: Kind, status: string) {
  const v = entity(c);
  return (
    (!status || v.statusId === status) &&
    (kind === "all" || kind === c.kind) &&
    (!f.title ||
      v.title.toLocaleLowerCase().includes(f.title.toLocaleLowerCase())) &&
    (!f.updatedFrom || Date.parse(v.updatedAt) >= Date.parse(f.updatedFrom)) &&
    (c.kind === "note"
      ? !f.executorAgentId && f.blocked === undefined
      : (!f.executorAgentId || c.task.executorAgentId === f.executorAgentId) &&
        (f.blocked === undefined || c.task.block.blocked === f.blocked))
  );
}
type Cursor<T> = { offset: number | null; items: T[] };
const cursor = <T>(): Cursor<T> => ({ offset: 0, items: [] });
async function read<T>(
  state: Cursor<T>,
  signal: AbortSignal,
  fetch: (offset: number) => Promise<Page<T>>,
  publish: () => void,
) {
  while (state.offset !== null) {
    signal.throwIfAborted();
    const page = await fetch(state.offset);
    signal.throwIfAborted();
    if (
      page.offset !== state.offset ||
      (page.hasMore &&
        (!page.items.length ||
          page.nextOffset === null ||
          page.nextOffset <= state.offset ||
          page.nextOffset >= page.total))
    )
      throw new Error("grid_page_continuation");
    state.items.push(...page.items);
    state.offset = page.hasMore ? page.nextOffset : null;
    publish();
  }
}
export function enumeration(api: BeeApi, board: string) {
  const statuses = cursor<Status>(),
    groups = new Map<string, Cursor<BoardCard>>();
  const snapshot = (): Collection => {
    const active = [
      ...new Map(
        statuses.items.filter((s) => !s.archivedAt).map((s) => [s.id, s]),
      ).values(),
    ];
    const cards = new Map<string, BoardCard>();
    for (const s of active)
      for (const c of groups.get(s.id)?.items ?? []) {
        const v = entity(c);
        if (!v.archivedAt && !v.deletedAt) cards.set(v.id, c);
      }
    return { statuses: active, cards: [...cards.values()] };
  };
  return async (signal: AbortSignal, publish: (v: Collection) => void) => {
    await read(
      statuses,
      signal,
      (offset) =>
        api.list(
          "statuses",
          board,
          { limit: 100, sortBy: "position", offset },
          signal,
        ),
      () => publish(snapshot()),
    );
    const queue = snapshot().statuses;
    let index = 0;
    const workers = Array.from(
      { length: Math.min(4, queue.length) },
      async () => {
        while (index < queue.length) {
          const status = queue[index++],
            state = groups.get(status.id) ?? cursor<BoardCard>();
          groups.set(status.id, state);
          await read(
            state,
            signal,
            (offset) =>
              api.notes!.listBoardCards(
                board,
                { statusId: status.id, limit: 100, offset },
                signal,
              ),
            () => publish(snapshot()),
          );
        }
      },
    );
    const completed = await Promise.allSettled(workers);
    const failed = completed.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
    return snapshot();
  };
}
