import { useEffect, useRef, useState } from "react";
import { navigate } from "@/routing/location";
import type { CreationController } from "./creation-controller";
import type { Fields } from "./creation-fields";

export function useCreationLeave(controller: CreationController<Fields>) {
  const [pending, setPending] = useState<(() => void) | null>(null);
  const pendingAction = useRef<(() => void) | null>(null);
  function queue(action: (() => void) | null) {
    pendingAction.current = action;
    setPending(() => action);
  }
  const bypass = useRef(false);
  function immediately(action: () => void) {
    bypass.current = true;
    try {
      action();
    } finally {
      bypass.current = false;
    }
  }
  function shouldConfirm() {
    const draft = controller.getSnapshot();
    return draft.dirty || (!!draft.envelope && draft.phase !== "completed");
  }
  const request = (action: () => void) => {
    if (shouldConfirm()) queue(action);
    else immediately(action);
  };

  useEffect(() => {
    const beforeNavigate = (event: Event) => {
      if (bypass.current || !shouldConfirm()) return;
      const { to, replace } = (
        event as CustomEvent<{ to: string; replace: boolean }>
      ).detail;
      event.preventDefault();
      queue(() => navigate(to, replace));
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!shouldConfirm()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beeteam:before-navigate", beforeNavigate);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("beeteam:before-navigate", beforeNavigate);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [controller]);

  return {
    pending,
    request,
    immediately,
    hasPending: () => !!pendingAction.current,
    stay: () => queue(null),
    async proceed(discard: boolean) {
      if (!pending) return;
      const persisted = discard
        ? await controller.discard()
        : await controller.keep();
      if (persisted) {
        queue(null);
        immediately(pending);
      }
    },
  };
}
