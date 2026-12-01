import { StrictMode } from "react";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { preview, project, type Layout } from "./layout-engine";

it("keeps mixed summaries outside the StrictMode render window through resize and cancellation", () => {
  const model: Layout = Array.from({ length: 1000 }, (_, index) => ({
    id: String(index),
    x: index % 4,
    y: Math.floor(index / 4) * 16,
    w: index % 3 === 2 ? 2 : 1,
    h: index % 3 === 0 ? 8 : 16,
  }));
  function windowFor(layout: Layout) {
    return (
      <StrictMode>
        <ul>
          {layout
            .filter((item) => item.y < 40 || item.id === "999")
            .map((item) => {
              const kind = Number(item.id) % 2 ? "note" : "task";
              return (
                <li key={item.id}>
                  <a href={`/${kind}/${item.id}`}>
                    {kind} {item.id}
                  </a>
                  <button>Menu</button>
                </li>
              );
            })}
        </ul>
      </StrictMode>
    );
  }
  const wide = project(model, 4);
  const view = render(windowFor(wide));
  expect(screen.getAllByRole("listitem").length).toBeLessThan(25);
  expect(screen.getByRole("link", { name: "note 999" })).toHaveAttribute(
    "href",
    "/note/999",
  );
  const narrow = project(wide, 1);
  const during = preview(narrow, { type: "resize", id: "999", w: 1, h: 64 }, 1);
  view.rerender(windowFor(during));
  view.rerender(windowFor(narrow));
  expect(during).toHaveLength(1000);
  expect(narrow.find((item) => item.id === "999")?.h).toBe(8);
  expect(wide.some((item) => item.w === 2)).toBe(true);
});
