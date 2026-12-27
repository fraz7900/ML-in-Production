import { describe, expect, it } from "vitest";

import { AccountDeleted } from "./deletion.js";

const eraseBy = "2027-01-24T12:00:00.000Z";

describe("the answer to a deletion (T-052)", () => {
  it("says until when the contents are erased, and nothing else", () => {
    expect(AccountDeleted.parse({ eraseBy })).toEqual({ eraseBy });
    for (const more of [{ accountId: "acct_x" }, { handle: "somebody" }, { status: "closed" }]) {
      expect(AccountDeleted.safeParse({ eraseBy, ...more }).success).toBe(false);
    }
  });

  it("needs a time in UTC", () => {
    for (const wrong of [undefined, null, "", "2027-01-24", "2027-01-24T12:00:00+05:00", 1_800_000_000]) {
      expect(AccountDeleted.safeParse({ eraseBy: wrong }).success).toBe(false);
    }
  });
});
