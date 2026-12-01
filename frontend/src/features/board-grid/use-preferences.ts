import { useEffect, useMemo, useSyncExternalStore } from "react";
import { preferenceStore } from "@/state/board-view-preferences";
import { apply, initial, type Operation } from "./order";

function controller(board: string) {
  const store = preferenceStore(board);
  const listeners = new Set<() => void>();
  let base = initial(),
    loaded = false,
    busy = false;
  const pending: Operation[] = [];
  let snapshot = { value: base, error: false, ready: false };
  const publish = (error = false) => {
    snapshot = { value: pending.reduce(apply, base), error, ready: loaded };
    listeners.forEach((fn) => fn());
  };
  async function flush() {
    if (busy) return;
    busy = true;
    try {
      if (!loaded) {
        base = await store.execute();
        loaded = true;
        publish();
      }
      while (pending.length) {
        base = await store.execute(pending[0]);
        pending.shift();
        publish();
      }
    } catch {
      publish(true);
    } finally {
      busy = false;
    }
  }
  return {
    snapshot: () => snapshot,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    start: flush,
    act: (op: Operation) => {
      pending.push(op);
      publish();
      void flush();
    },
  };
}
export function usePreferences(board: string, enabled = true) {
  const control = useMemo(() => controller(board), [board]);
  const state = useSyncExternalStore(control.subscribe, control.snapshot);
  useEffect(() => {
    if (enabled) void control.start();
  }, [control, enabled]);
  return { ...state, act: control.act, retry: control.start };
}
