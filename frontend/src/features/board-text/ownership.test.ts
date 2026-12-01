import { it, expect, vi } from "vitest";
import { testDraftLocks } from "@/test/draft-locks";
import { BoardTextLease } from "./ownership";
it("keeps one board draft writer across tabs until its session closes", async () => {
  const locks = testDraftLocks();
  const a = new BoardTextLease("same-profile-board", locks as LockManager),
    b = new BoardTextLease("same-profile-board", locks as LockManager);
  a.acquire();
  await vi.waitFor(() => expect(a.status).toBe("owner"));
  b.acquire();
  await vi.waitFor(() => expect(b.status).toBe("other"));
  a.close();
  await vi.waitFor(() => expect(b.status).toBe("owner"));
  b.close();
});
