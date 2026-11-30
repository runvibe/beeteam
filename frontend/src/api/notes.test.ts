import { describe, expect, it, vi } from "vitest";
import { createNotesApi } from "./notes";

const note = { id: "note" };

it("adapts note lifecycle to versioned and idempotent HTTP writes", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => Response.json(note));
  const notes = createNotesApi({
    baseUrl: "https://test.invalid/api/v1",
    fetch,
  });
  await notes.create(
    "a/b",
    { title: "hello", content: "raw", statusId: "status" },
    "key",
  );
  await notes.update("note", { content: "raw\n" }, 5, "update");
  await notes.move("note", { statusId: "next", beforeNoteId: null }, 6, "move");
  await notes.archive(
    "note",
    { archived: false, restoreStatusId: "next" },
    7,
    "archive",
  );
  await notes.delete("note", 8, "delete");
  expect(
    fetch.mock.calls.map(([url, init]) => [
      url,
      init?.method,
      (init?.headers as Headers).get("if-match"),
      (init?.headers as Headers).get("idempotency-key"),
      (init?.headers as Headers).get("x-actor-kind"),
      init?.body,
    ]),
  ).toEqual([
    [
      "https://test.invalid/api/v2/boards/a%2Fb/notes",
      "POST",
      null,
      "key",
      "human",
      '{"title":"hello","content":"raw","statusId":"status"}',
    ],
    [
      "https://test.invalid/api/v2/notes/note",
      "PATCH",
      '"5"',
      "update",
      "human",
      '{"content":"raw\\n"}',
    ],
    [
      "https://test.invalid/api/v2/notes/note/move",
      "POST",
      '"6"',
      "move",
      "human",
      '{"statusId":"next","beforeNoteId":null}',
    ],
    [
      "https://test.invalid/api/v2/notes/note/archive",
      "POST",
      '"7"',
      "archive",
      "human",
      '{"archived":false,"restoreStatusId":"next"}',
    ],
    [
      "https://test.invalid/api/v2/notes/note",
      "DELETE",
      '"8"',
      "delete",
      "human",
      undefined,
    ],
  ]);
});

describe("note lists", () => {
  it("retains false filters and zero offsets for paginated queries", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => Response.json({ items: [] }));
    const notes = createNotesApi({ fetch });
    await notes.listBoardCards("board", {
      statusId: "status",
      blocked: false,
      offset: 0,
    });
    expect(fetch.mock.calls[0][0]).toBe(
      "/api/v2/boards/board/cards?statusId=status&blocked=false&offset=0",
    );
  });
});
