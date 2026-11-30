import { useInfiniteQuery } from "@tanstack/react-query";
import { useApi } from "@/api/context";
import { nextPageOffset } from "@/api/page-continuation";
import { Button } from "@/components/ui/button";
import { QueryState, NoData } from "@/components/shared";
import { navigate, destination } from "@/routing/location";
import { t, useLocale } from "@/i18n";

export function ArchivedNotes({ boardId }: { boardId: string }) {
  useLocale();
  const api = useApi();
  const query = useInfiniteQuery({
    queryKey: ["archived-board-notes", boardId], initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => api.notes!.list(boardId, { archived: true, offset: pageParam, limit: 20 }, signal),
    getNextPageParam: (last, pages) => nextPageOffset(last, pages, note => note.id),
  });
  const notes = [...new Map(query.data?.pages.flatMap(page => page.items).map(note => [note.id, note]) ?? []).values()];
  return <section className="archived-notes"><h2>{t("boardCards.archived")}</h2><QueryState query={query}>
    {notes.map(note => <Button key={note.id} variant="ghost" className="archived-note-link" onClick={() => navigate(destination(`/notes/${note.id}`))}><span>{note.title}</span><span className="small-note">{note.excerpt}</span></Button>)}
    {!notes.length && <NoData title={t("boardCards.noArchived")} description={t("boardCards.archiveDescription")} />}
    {query.hasNextPage && <Button variant="outline" disabled={query.isFetching} onClick={() => void query.fetchNextPage()}>{t("common.loadMore")}</Button>}
  </QueryState></section>;
}
