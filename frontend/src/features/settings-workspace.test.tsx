import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { ApiProvider } from "@/api/context";
import { createMockApi } from "@/api/mock";
import { setLocalePreference } from "@/i18n";
import { isKnownRoute, navigate } from "@/routing/location";
import { App } from "@/App";

beforeEach(() => {
  setLocalePreference("en");
  history.replaceState({}, "", "/app/settings/appearance");
});

it("opens dedicated settings pages, preserves the chat workspace and supports browser navigation", async () => {
  render(
    <ApiProvider api={createMockApi({ delay: 0 })}>
      <App homeEnabled />
    </ApiProvider>,
  );
  const workspace = document.querySelector(".chat-workspace");
  expect(
    screen.getByRole("heading", { level: 1, name: "Appearance" }),
  ).toBeVisible();
  expect(workspace).not.toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: "Language" }));
  expect(location.pathname).toBe("/app/settings/language");
  expect(screen.getByRole("link", { name: "Language" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(
    screen.getByRole("heading", { level: 1, name: "Language" }),
  ).toHaveFocus();
  act(() => {
    history.replaceState({}, "", "/app/settings/appearance");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(
    screen.getByRole("heading", { level: 1, name: "Appearance" }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("link", { name: "Archived conversations" }));
  expect(
    await screen.findByText(
      "Archived conversations are unavailable on this connection.",
    ),
  ).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  act(() => navigate("/home"));
  expect(document.querySelector(".chat-workspace")).toBe(workspace);
  expect(workspace).toBeVisible();
});

it("recognizes every settings page without accepting unknown subsections", () => {
  for (const page of [
    "",
    "/appearance",
    "/chat",
    "/voice",
    "/archived",
    "/language",
    "/privacy",
    "/connection",
    "/data",
  ])
    expect(isKnownRoute(`/settings${page}`)).toBe(true);
  expect(isKnownRoute("/settings/unknown")).toBe(false);
});
