import { beforeEach, expect, it } from "vitest";
import { appHref, isKnownRoute, navigate, replaceCanonicalUrl, safeOrigin } from "./location";

beforeEach(() => history.replaceState({}, "", "/app/boards"));
it("mounts manual and note routes without stealing entity slugs", () => {
  for (const path of ["/create/agents", "/create/teams", "/create/boards", "/create/tasks", "/create/notes", "/boards/one/notes/new", "/notes/one", "/agents/create", "/teams/new"]) {
    expect(isKnownRoute(path)).toBe(true);
    expect(appHref(path)).toBe(`/app${path}`);
  }
  expect(isKnownRoute("/create/secrets")).toBe(false);
  expect(isKnownRoute("/notes/one/invalid")).toBe(false);
  expect(safeOrigin("https://example.com/create/teams")).toBeNull();
  expect(safeOrigin("/create/teams?draftId=one")).toBe("/create/teams?draftId=one");
});
it("allows an editor to retain its current screen while resolving dirty navigation", () => {
  const guard = (event: Event) => event.preventDefault();
  window.addEventListener("beeteam:before-navigate", guard);
  try {
    navigate("/create/notes");
    expect(location.pathname).toBe("/app/boards");
    replaceCanonicalUrl("/notes/canonical");
    expect(location.pathname).toBe("/app/notes/canonical");
  } finally { window.removeEventListener("beeteam:before-navigate", guard); }
  navigate("/create/teams");
  expect(location.pathname).toBe("/app/create/teams");
});
