import { describe, expect, it } from "vitest";

import { AccountStatusReason, AccountStatusView, CallConsentConfirmError } from "./index.js";

const until = "2027-01-03T18:00:00.000Z";

describe("a person's own account status (T-053)", () => {
  it("has exactly three shapes", () => {
    for (const view of [
      { status: "active" },
      { status: "suspended", until, reason: "harassment" },
      { status: "suspended", until: null, reason: "review" },
      { status: "banned", reason: "rules" },
    ]) expect(AccountStatusView.parse(view)).toEqual(view);
  });

  it("refuses everything that is missing or too much", () => {
    for (const wrong of [
      {},
      { status: "closed" },
      { status: "active", reason: "rules" },
      { status: "suspended", reason: "rules" },
      { status: "suspended", until, reason: "rules", reportId: "rpt_x" },
      { status: "suspended", until: "tomorrow", reason: "rules" },
      { status: "suspended", until },
      { status: "banned" },
      { status: "banned", until: null, reason: "rules" },
      { status: "banned", reason: "danger" },
    ]) expect(AccountStatusView.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
  });

  it("names five broad reasons, and none that would warn somebody or point at a report", () => {
    expect([...AccountStatusReason.options].sort()).toEqual(["adults_only", "harassment", "review", "rules", "spam"]);
  });

  it("an app can read a reason that it does not know as `rules`, as the comment asks for", () => {
    expect(AccountStatusView.safeParse({ status: "banned", reason: "a_later_word" }).success).toBe(false);
    expect(AccountStatusReason.catch("rules").parse("a_later_word")).toBe("rules");
    expect(AccountStatusReason.catch("rules").parse("spam")).toBe("spam");
  });

  it("the consent confirmation can say `suspended` like every other signed-in request", () => {
    expect(CallConsentConfirmError.parse({ error: "suspended" })).toEqual({ error: "suspended" });
    expect(CallConsentConfirmError.safeParse({ error: "suspended", until }).success).toBe(false);
  });
});
