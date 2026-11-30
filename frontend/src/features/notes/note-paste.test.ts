import { expect, it } from "vitest";
import { sanitizeNotePaste } from "./note-paste";

it("preserves supported text and images while removing active content from clipboard HTML", () => {
  const result = sanitizeNotePaste(
    '<p style="font-size:18px" class="MsoNormal"><strong>Good</strong> <font>plain</font></p>' +
      '<script>alert(1)</script><svg onload="alert(2)"></svg>' +
      '<a href="javascript:alert(3)" onclick="alert(4)">unsafe</a>' +
      '<img src="data:image/gif;base64,AAAA" alt="Image substitute">' +
      '<img src="https://example.com/bee.png" alt="Bee">',
  );
  expect(result.simplified).toBe(true);
  expect(result.html).toContain("<strong>Good</strong> plain");
  expect(result.html).toContain("Image substitute");
  expect(result.html).toContain('src="https://example.com/bee.png" alt="Bee"');
  expect(result.html).not.toMatch(/script|alert|style=|data:image|svg/);
});
