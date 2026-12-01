import { it, expect, vi } from "vitest";
import { TextSession } from "./use-board-texts";
it("shares one full-document load between selection and a starting drag", async () => {
  const api = {
    get: vi.fn(async () => ({
      id: "text",
      version: 1,
      content: "full",
      style: { fontSize: 20, fontWeight: 400, align: "left", color: "default" },
      frame: { x: 0, y: 0, w: 336, h: 144, z: 0 },
    })),
  };
  const session = new TextSession("board", api as never);
  const [a, b] = await Promise.all([
    session.open("text"),
    session.open("text"),
  ]);
  expect(a).toBe(b);
  expect(api.get).toHaveBeenCalledTimes(1);
});
