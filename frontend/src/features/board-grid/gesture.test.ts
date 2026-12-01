import { expect, it } from "vitest";
import {
  offsetOperation,
  surfaceTarget,
  threshold,
} from "./surface-interaction";
it.each([
  "a",
  "button",
  "label",
  "select",
  "textarea",
  'div role="switch"',
  'div contenteditable="true"',
  "div data-no-drag",
])("excludes descendants of %s", (tag) => {
  const parent = document.createElement("div");
  parent.innerHTML = `<${tag}><span></span></${tag.split(" ")[0]}>`;
  expect(surfaceTarget(parent.firstElementChild)).toBe(false);
  if (parent.querySelector("span"))
    expect(surfaceTarget(parent.querySelector("span"))).toBe(false);
});
it("arms preview text after six pixels", () => {
  expect(surfaceTarget(document.createElement("p"))).toBe(true);
  expect(threshold(5, 0)).toBe(false);
  expect(threshold(6, 0)).toBe(true);
});
it("clamps the selected resize axes to panel and row limits", () => {
  const cell = { id: "a", x: 1, y: 0, w: 1, h: 16 };
  expect(offsetOperation(cell, 20, 100, 3, "right")).toMatchObject({
    w: 2,
    h: 16,
  });
  expect(offsetOperation(cell, 20, -100, 3, "bottom")).toMatchObject({
    w: 1,
    h: 8,
  });
  expect(offsetOperation(cell, 20, 100, 3, "corner")).toMatchObject({
    w: 2,
    h: 64,
  });
});
