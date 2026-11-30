import { useEffect, useSyncExternalStore } from "react";
const eventName = "beeteam:navigate";
// Components parse logical routes; only the browser history and hrefs carry the mount path.
function logicalPath(path: string) {
  if (/^\/app\/?(?:\?|#|$)/.test(path)) return path.replace(/^\/app\/?/, "/home");
  return path.replace(/^\/app(?=\/)/, "");
}
const mounted = () => /^\/app(?:\/|$)/.test(location.pathname);
export function appHref(to: string) {
  if (/^\/home\/?(?:[?#]|$)/.test(to)) return to.replace(/^\/home\/?/, "/app/");
  return /^\/(boards|tasks|agents|teams|settings|create|notes)(?:\/|[?#]|$)/.test(to) ? "/app" + to : to;
}
export function canonicalizeEntry() {
  const entry = new URL(location.href);
  entry.searchParams.delete("demo");
  let next = entry.pathname === "/" ? "/app/" : appHref(entry.pathname);
  if (next === "/app" || /^\/app\/home\/?$/.test(next)) next = "/app/";
  const target = next + entry.search + entry.hash;
  if (target !== location.pathname + location.search + location.hash) history.replaceState(history.state, "", target);
}
export const currentUrl = () => logicalPath(location.pathname) + location.search;
export function navigationHref(to: string) {
  if (!to.startsWith("/") || to.startsWith("//")) return to;
  const url = new URL(to, location.origin);
  const path = mounted() ? appHref(url.pathname) : url.pathname;
  return path + url.search + url.hash;
}
function subscribe(notify: () => void) {
  window.addEventListener("popstate", notify);
  window.addEventListener(eventName, notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener(eventName, notify);
  };
}
export function useLocation() {
  return useSyncExternalStore(subscribe, currentUrl, () => "/boards");
}
const positions = new Map<
  string,
  { x: number; y: number; column: number; panel: number }
>();
function savePosition(url: string) {
  positions.set(url, {
    x: window.scrollX,
    y: window.scrollY,
    column: document.querySelector(".kanban")?.scrollLeft ?? 0,
    panel:
      document.querySelector(".detail-scroll, [data-detail-scroll]")
        ?.scrollTop ?? 0,
  });
}
export function navigate(to: string, replace = false) {
  const href = navigationHref(to);
  to = logicalPath(href);
  savePosition(currentUrl());
  const previous = currentUrl();
  if (to === previous) return;
  if (!window.dispatchEvent(new CustomEvent("beeteam:before-navigate", { cancelable: true, detail: { to, replace } }))) return;
  const detailView = (url: string) =>
    ["task.view", "agent.view", "team.view"]
      .map((key) => new URLSearchParams(url.split("?")[1]).get(key) ?? "")
      .join("|");
  if (
    to.split("?")[0] === previous.split("?")[0] &&
    detailView(to) === detailView(previous)
  )
    positions.set(to, positions.get(previous)!);
  let old = window.history.state;
  if (!old?.bee) {
    old = { bee: true, index: 0 };
    window.history.replaceState(old, "");
  }

  const from = safeOrigin(new URLSearchParams(to.split("?")[1]).get("from"));
  const samePage =
    to.split("?")[0].replace(/\/settings$/, "") ===
      previous.split("?")[0].replace(/\/settings$/, "") &&
    from === (old.returnUrl ?? null);
  const next = {
    bee: true,
    index: old.index + (replace ? 0 : 1),
    returnIndex: samePage
      ? old.returnIndex
      : from === previous
        ? old.index
        : undefined,
    returnUrl: samePage ? old.returnUrl : from,
    detailReturn:
      samePage && detailView(to) === detailView(previous)
        ? old.detailReturn
        : undefined,
  };
  window.history[replace ? "replaceState" : "pushState"](next, "", href);
  window.dispatchEvent(new Event(eventName));
}
export function safeOrigin(value: string | null): string | null {
  if (value) value = logicalPath(value);
  if (
    !value ||
    (!/^\/(boards|tasks|agents|teams|home|settings|create|notes)(\/|\?|$)/.test(value) &&
      value !== "/" &&
      !value.startsWith("/?")) ||
    value.startsWith("//")
  )
    return null;
  try {
    const url = new URL(value, location.origin);
    return url.origin === location.origin && isKnownRoute(url.pathname)
      ? url.pathname + url.search
      : null;
  } catch {
    return null;
  }
}
export function destination(path: string) {
  return navigationHref(`${path}?${new URLSearchParams({ from: currentUrl() })}`);
}
/** Canonical identity replacement must not create a navigation or lose return indexes. */
export function replaceCanonicalUrl(to: string) {
  const href = navigationHref(to);
  to = logicalPath(href);
  const previous = currentUrl();
  if (to === previous) return;
  savePosition(previous);
  positions.set(to, positions.get(previous)!);
  const state = window.history.state;
  window.history.replaceState(
    state?.bee
      ? {
          ...state,
          returnUrl: safeOrigin(
            new URLSearchParams(to.split("?")[1]).get("from"),
          ),
        }
      : state,
    "",
    href,
  );
  window.dispatchEvent(new Event(eventName));
}
export function goBack(fallback = "/boards") {
  const from = safeOrigin(new URLSearchParams(location.search).get("from"));
  savePosition(currentUrl());
  const entry = window.history.state;
  if (
    from &&
    entry?.bee &&
    entry.returnUrl === from &&
    Number.isInteger(entry.returnIndex) &&
    entry.returnIndex < entry.index
  )
    window.history.go(entry.returnIndex - entry.index);
  else navigate(from ?? fallback, true);
}
export function useRestorePosition() {
  const url = useLocation();
  useEffect(() => {
    const position = positions.get(url);
    const save = () => {
      // A view switch can emit a delayed scroll event after its old tree was hidden.
      if (currentUrl() === url) savePosition(url);
    };
    window.addEventListener("scroll", save, true);
    const frame = requestAnimationFrame(() => {
      window.scrollTo(position?.x ?? 0, position?.y ?? 0);
      const column = document.querySelector(".kanban");
      if (column) column.scrollLeft = position?.column ?? 0;
      const panel = document.querySelector(
        ".detail-scroll, [data-detail-scroll]",
      );
      if (panel) panel.scrollTop = position?.panel ?? 0;
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", save, true);
    };
  }, [url]);
}

export function subroute(path: string) {
  const params = new URLSearchParams(location.search);
  params.set("from", currentUrl());
  return path + `?${params}`;
}
export function isKnownRoute(url: string) {
  return /^\/(?:create\/(?:agents|teams|boards|tasks|notes)|notes\/[^/]+|boards\/[^/]+\/notes\/new|settings(?:\/(?:appearance|chat|voice|archived|language|privacy|connection|data))?|home|boards(?:\/[^/]+(?:\/settings)?)?|tasks\/[^/]+|agents(?:\/[^/]+(?:\/settings)?)?|teams(?:\/[^/]+(?:\/settings)?)?)?\/?$/.test(
    url.split("?")[0],
  );
}
