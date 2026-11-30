import { readFileSync } from "node:fs";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { App } from "@/App";
import { ApiProvider } from "@/api/context";
import { createMockApi } from "@/api/mock";
import { createManagedAgentApi } from "@/api/managed-agents";
import { useChatPanel } from "@/state/chat-panel";
import { useSessionsSidebar } from "@/state/sessions-sidebar";
import { setLocalePreference } from "@/i18n";

it.each([true, false])("orders navigation controls when homeEnabled is %s", (homeEnabled) => {
  setLocalePreference("pt");
  window.history.replaceState({}, "", "/boards");
  const api = {
    ...createMockApi({ delay: 0 }),
    managedAgents: {
      ...createManagedAgentApi(),
      sessions: async () => ({ items: [], nextCursor: null }),
    },
  };
  useSessionsSidebar.setState({ open: false, drawer: false });
  render(
    <ApiProvider api={api}>
      <App homeEnabled={homeEnabled} />
    </ApiProvider>,
  );
  const nav = screen.getByRole("navigation", { name: "Navegação principal" });
  const expected = [
    ...(homeEnabled ? ["Início"] : []),
    "Hive",
  ];
  const controls = expected.map((name) => within(nav).getByRole("button", { name }));
  expect(
    within(nav).getAllByRole("button").filter((button) => controls.includes(button)),
  ).toEqual(controls);
  expect(within(nav).queryByRole("button", { name: "Mostrar ou ocultar sessões" })).toBeNull();
  const chat = screen.getByRole("complementary", { name: "Chat com o líder" });
  expect(within(chat).getByRole("button", { name: "Mostrar ou ocultar sessões" })).toBeVisible();
});

it("uses a fixed icon navigation with keyboard tooltips and updates the active route", async () => {
  window.history.replaceState({}, "", "/boards");
  const user = userEvent.setup();
  render(
    <ApiProvider api={createMockApi({ delay: 0 })}>
      <App />
    </ApiProvider>,
  );
  expect(
    screen.queryByRole("button", {
      name: /Recolher navegação|Expandir navegação/,
    }),
  ).not.toBeInTheDocument();
  const brand = screen.getByRole("link", { name: "Bee Team - ir para boards" });
  expect(brand).toHaveTextContent("");
  const nav = screen.getByRole("navigation", { name: "Navegação principal" });
  const hive = within(nav).getByRole("button", { name: "Hive" });
  expect(within(nav).queryByRole("button", { name: "Tarefas" })).toBeNull();
  expect(within(nav).queryByRole("button", { name: "Times" })).toBeNull();
  expect(hive).toHaveAttribute("aria-current", "page");
  expect(hive).toHaveTextContent("");
  await user.tab();
  expect(brand).toHaveFocus();
  await user.tab();
  expect(within(nav).getByRole("button", { name: "Criar" })).toHaveFocus();
  await user.tab();
  expect(hive).toHaveFocus();
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Hive");
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  const sections = screen.getByRole("navigation", { name: "Navegação do Hive" });
  expect(
    within(sections).getAllByRole("link").map((link) => link.getAttribute("aria-label")),
  ).toEqual(["Boards", "Agentes", "Times"]);
  const boards = within(sections).getByRole("link", { name: "Boards" });
  expect(boards).toHaveAttribute("aria-current", "page");
  const agents = within(sections).getByRole("link", { name: "Agentes" });
  await user.click(agents);
  expect(location.pathname).toBe("/agents");
  expect(agents).toHaveAttribute("aria-current", "page");
  expect(boards).not.toHaveAttribute("aria-current");
  expect(hive).toHaveAttribute("aria-current", "page");
  await user.click(within(sections).getByRole("link", { name: "Times" }));
  expect(location.pathname).toBe("/teams");
  expect(
    screen.getByRole("button", { name: "Configurações globais" }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: /Ativar tema/ })).toBeVisible();
});

it("keeps chat available through its header without a sidebar toggle", async () => {
  window.history.replaceState({}, "", "/boards");
  useChatPanel.setState({ teamId: null, picking: false, open: false });
  const user = userEvent.setup();
  render(
    <ApiProvider api={createMockApi({ delay: 0 })}>
      <App />
    </ApiProvider>,
  );
  const nav = screen.getByRole("navigation", { name: "Navegação principal" });
  expect(within(nav).queryByRole("button", { name: "Chat com o líder" })).toBeNull();
  const chat = screen.getByRole("complementary", { name: "Chat com o líder" });
  expect(chat).toHaveAttribute("data-floating", "true");
  await user.click(screen.getByRole("button", { name: "Encaixar chat no painel" }));
  expect(chat).not.toHaveAttribute("data-floating");
  await user.click(screen.getByRole("button", { name: "Deixar chat flutuante" }));
  expect(chat).toHaveAttribute("data-floating", "true");
});

it("keeps the navigation rail and its controls at most 75% of their former size", () => {
  const style = document.createElement("style");
  style.textContent = readFileSync("src/navigation.css", "utf8");
  document.head.append(style);
  const pixels = (element: Element, value: string) => {
    const variable = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    return Number.parseFloat(
      variable ? getComputedStyle(element).getPropertyValue(variable) : value,
    );
  };
  try {
    window.history.replaceState({}, "", "/boards");
    render(
      <ApiProvider api={createMockApi({ delay: 0 })}>
        <App />
      </ApiProvider>,
    );
    const shell = document.querySelector(".app-shell.icon-navigation")!;
    const column = getComputedStyle(shell).gridTemplateColumns.split(/\s+/)[0];
    expect(pixels(shell, column)).toBeLessThanOrEqual(68 * 0.75);
    const rail = document.querySelector(".navigation-rail")!;
    const controls = rail.querySelectorAll(".navigation-logo, .navigation-button, .navigation-footer button, .navigation-footer a");
    expect(controls.length).toBeGreaterThan(0);
    for (const control of Array.from(controls)) {
      const { width, height } = getComputedStyle(control);
      expect(pixels(control, width)).toBeLessThanOrEqual(44 * 0.75);
      expect(pixels(control, height)).toBeLessThanOrEqual(44 * 0.75);
      expect(pixels(control, width)).toBeGreaterThanOrEqual(24);
      expect(pixels(control, height)).toBeGreaterThanOrEqual(24);
    }
  } finally {
    style.remove();
  }
});

it("keeps the navigation immediately below the logo and preferences at the bottom", () => {
  const style = document.createElement("style");
  style.textContent = readFileSync("src/navigation.css", "utf8");
  document.head.append(style);
  try {
    render(
      <ApiProvider api={createMockApi({ delay: 0 })}>
        <App homeEnabled />
      </ApiProvider>,
    );
    const rail = document.querySelector(".navigation-rail")!;
    const footer = rail.querySelector(".navigation-footer")!;
    expect(getComputedStyle(rail).gridTemplateRows).toMatch(
      /^var\(--navigation-control-size\)\s+auto\s/,
    );
    expect(getComputedStyle(rail).overflowY).toBe("auto");
    expect(getComputedStyle(footer).alignSelf).toBe("end");
  } finally {
    style.remove();
  }
});

it("keeps the breadcrumb header aligned with the main content gutter", () => {
  const style = document.createElement("style");
  style.textContent = readFileSync("src/navigation.css", "utf8");
  document.head.append(style);
  try {
    render(
      <div className="app-shell icon-navigation">
        <div className="main-shell">
          <header className="topbar">
            <nav aria-label="Breadcrumb">Breadcrumb</nav>
          </header>
          <main>Content</main>
        </div>
      </div>,
    );
    const header = getComputedStyle(screen.getByRole("banner"));
    const main = getComputedStyle(screen.getByRole("main"));
    // JSDOM leaves logical padding unresolved in the physical properties.
    expect(header.paddingLeft).not.toBe("0px");
    expect(header.paddingRight).not.toBe("0px");
    expect(header.paddingInline).toBe("0.5rem");
    expect(main.paddingInline).toBe("0.5rem");
  } finally {
    style.remove();
  }
});

it("offers preset panel layouts in the navigation footer and persists the chosen order", async () => {
  setLocalePreference("en");
  window.history.replaceState({}, "", "/boards");
  useChatPanel.setState({
    teamId: null,
    picking: false,
    open: true,
    panelOrder: ["sessions", "content", "chat"],
    side: "right",
  });
  useSessionsSidebar.setState({ open: true, drawer: false });
  const user = userEvent.setup();
  render(
    <ApiProvider api={createMockApi({ delay: 0 })}>
      <App />
    </ApiProvider>,
  );
  const nav = screen.getByRole("navigation", { name: "Main navigation" });
  expect(within(nav).queryByRole("button", { name: "Panel layouts" })).toBeNull();
  const footer = document.querySelector<HTMLElement>(".navigation-footer")!;
  const trigger = within(footer).getByRole("button", { name: "Panel layouts" });
  expect(trigger.parentElement).toBe(footer);
  expect(trigger).toHaveAttribute("title", "Panel layouts");
  expect(trigger).not.toHaveClass("navigation-button");
  await user.click(trigger);
  const layouts = screen.getByRole("radiogroup", { name: "Panel layouts" });
  expect(within(layouts).getAllByRole("radio")).toHaveLength(6);
  const option = within(layouts).getByRole("radio", { name: "Chat, Content, Sessions" });
  await user.click(option);
  expect(option).toBeChecked();
  expect(useChatPanel.getState()).toMatchObject({
    panelOrder: ["chat", "content", "sessions"],
    side: "left",
  });
  expect(document.querySelector(".chat-workspace")).toHaveAttribute(
    "data-panel-order",
    "chat,content,sessions",
  );
  expect(JSON.parse(localStorage.getItem("beeteam-chat-panel")!).state.panelOrder).toEqual([
    "chat", "content", "sessions",
  ]);
  expect(screen.queryByRole("button", { name: /Move (sessions|content|chat) to the/ })).toBeNull();
});

it("always focuses a fresh blank chat when Home is clicked repeatedly", async () => {
  setLocalePreference("pt");
  window.history.replaceState({}, "", "/boards");
  useChatPanel.setState({ teamId: "previous-team", conversationId: "saved", contentOpen: true, open: false });
  const user = userEvent.setup();
  render(<ApiProvider api={createMockApi({ delay: 0 })}><App homeEnabled /></ApiProvider>);
  const home = screen.getByRole("button", { name: "Início" });
  await user.click(home);
  const first = useChatPanel.getState().resetGeneration;
  expect(useChatPanel.getState()).toMatchObject({ teamId: null, conversationId: null, freshConversation: true, open: true, contentOpen: false });
  expect(home).toHaveAttribute("aria-current", "page");
  await user.click(home);
  expect(useChatPanel.getState().resetGeneration).toBe(first + 1);
  expect(useChatPanel.getState().contentOpen).toBe(false);
  expect(home).toHaveAttribute("aria-current", "page");
});
