import { useEffect, useRef, useState } from "react";
import { currentUrl, navigate } from "@/routing/location";
import type { NoteSaveController } from "./note-save-controller";

type Exit = () => void;
type NavigationRequest = { to: string; replace: boolean };
type HistoryState = { bee?: boolean; index?: number };

export function useNoteNavigationGuard(controller: NoteSaveController) {
  const [exit, setExit] = useState<Exit | null>(null);
  const allow = useRef(false);
  const leaving = useRef(false);
  const page = useRef({
    url: currentUrl(),
    state: history.state as HistoryState,
  });
  useEffect(() => {
    let restorePop = false;
    const snapshot = () => controller.getSnapshot();
    const dirty = () => snapshot().dirty || !!snapshot().pending;
    const confirm = (action: Exit) => setExit(() => action);
    const track = () => {
      page.current = { url: currentUrl(), state: history.state };
    };
    const internal = (event: Event) => {
      if (allow.current || !dirty()) return;
      const { to, replace } = (event as CustomEvent<NavigationRequest>).detail;
      event.preventDefault();
      confirm(() => navigate(to, replace));
    };
    const pop = (event: PopStateEvent) => {
      if (restorePop) {
        restorePop = false;
        event.stopImmediatePropagation();
        return;
      }
      if (allow.current || !dirty() || page.current.url === currentUrl()) {
        track();
        return;
      }
      const original = page.current.state;
      const target = event.state as HistoryState | null;
      if (
        !original?.bee ||
        !target?.bee ||
        original.index === undefined ||
        target.index === undefined
      )
        return;
      const delta = target.index - original.index;
      if (!delta) return;
      event.stopImmediatePropagation();
      restorePop = true;
      history.go(-delta);
      confirm(() => history.go(delta));
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (dirty() && !snapshot().durable) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beeteam:before-navigate", internal);
    window.addEventListener("beeteam:navigate", track);
    window.addEventListener("popstate", pop, true);
    window.addEventListener("beforeunload", unload);
    return () => {
      window.removeEventListener("beeteam:before-navigate", internal);
      window.removeEventListener("beeteam:navigate", track);
      window.removeEventListener("popstate", pop, true);
      window.removeEventListener("beforeunload", unload);
    };
  }, [controller]);

  async function leave(choice: "save" | "keep" | "discard") {
    if (!exit || leaving.current) return;
    leaving.current = true;
    try {
      if (choice === "save" && !(await controller.flushAll())) return;
      if (choice === "discard" && !(await controller.discard())) return;
      await controller.storageIdle();
      const current = controller.getSnapshot();
      if ((current.dirty || current.pending) && !current.durable) return;
      allow.current = true;
      const action = exit;
      setExit(null);
      action();
    } finally {
      leaving.current = false;
    }
  }
  return { pending: !!exit, stay: () => setExit(null), leave };
}
