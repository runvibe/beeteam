import { beforeEach } from "vitest";
import { setLocalePreference } from "@/i18n";
beforeEach(() => setLocalePreference("pt"));
import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
afterEach(cleanup);
// jsdom has no layout engine; Radix observes size for switch measurement.
class TestResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof window !== "undefined") window.ResizeObserver = TestResizeObserver;

if (typeof window !== "undefined") window.scrollTo = () => {};

import { testDraftLocks } from "./draft-locks";
if (typeof window !== "undefined" && !navigator.locks)
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: testDraftLocks(),
  });
