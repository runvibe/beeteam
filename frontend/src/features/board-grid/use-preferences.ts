import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  browserPreferenceScope,
  preferenceStore,
} from "@/state/board-view-preferences";
import { apply, initial, type Operation } from "./order";

const idle = { value: initial(), error: false, ready: false };
const controllers = new Map<string, ReturnType<typeof controller>>();

function controller(board: string, scope: string, onIdle: () => void) {
  const store = preferenceStore(board, scope);
  const listeners = new Set<() => void>();
  let base = initial(),
    loaded = false,
    busy = false;
  const pending: Operation[] = [];
  const releaseIfIdle = () => {
    if (!listeners.size && !pending.length) onIdle();
  };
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
      releaseIfIdle();
    }
  }
  return {
    snapshot: () => snapshot,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
        releaseIfIdle();
      };
    },
    start: () => {
      if (!snapshot.error) void flush();
    },
    retry: flush,
    act: (op: Operation) => {
      pending.push(op);
      publish();
      void flush();
    },
  };
}
export function usePreferences(board: string, enabled = true) {
  const native = window.__BEE_LOCAL_DRAFT_SCOPE__;
  const scope = native ?? browserPreferenceScope();
  const key = JSON.stringify([native ? "native" : "browser", scope, board]);
  const control = useMemo(() => {
    // Render only observes the registry. A subscription or operation owns
    // the controller until its last subscriber and pending write are gone.
    const acquire = () => {
      const found = controllers.get(key);
      if (found) return found;
      const created = controller(board, scope, () => {
        if (controllers.get(key) === created) controllers.delete(key);
      });
      controllers.set(key, created);
      return created;
    };
    return {
      snapshot: () => controllers.get(key)?.snapshot() ?? idle,
      subscribe: (fn: () => void) => acquire().subscribe(fn),
      start: () => acquire().start(),
      retry: () => acquire().retry(),
      act: (op: Operation) => acquire().act(op),
    };
  }, [board, scope, key]);
  const state = useSyncExternalStore(control.subscribe, control.snapshot);
  useEffect(() => {
    if (enabled) void control.start();
  }, [control, enabled]);
  return { ...state, act: control.act, retry: control.retry };
}
