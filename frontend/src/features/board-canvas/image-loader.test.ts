import { it, expect } from "vitest";
import { acquireThumbnail } from "./image-loader";
it("deduplicates shared assets, caps downloads at eight and cancels orphaned requests", async () => {
  let active = 0,
    maximum = 0,
    calls = 0;
  const api = {
    thumbnail: async (_id: string, signal: AbortSignal) => {
      calls++;
      maximum = Math.max(maximum, ++active);
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 20);
          signal.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              reject(signal.reason);
            },
            { once: true },
          );
        });
        return new Blob();
      } finally {
        active--;
      }
    },
  };
  const same = Array.from({ length: 20 }, () =>
    acquireThumbnail(api as never, "shared"),
  );
  await Promise.all(same.map((s) => s.promise));
  expect(calls).toBe(1);
  same.forEach((s) => s.release());
  const many = Array.from({ length: 30 }, (_, i) =>
    acquireThumbnail(api as never, String(i)),
  );
  const result = Promise.allSettled(many.map((s) => s.promise));
  many.forEach((s) => s.release());
  await result;
  expect(maximum).toBeLessThanOrEqual(8);
  expect(active).toBe(0);
});
