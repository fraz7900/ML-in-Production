import type { FriendRequest } from "@yaarian/shared";

import { applyRequestEvent, inboxRows } from "../src/viewmodel/requests";
import { applyChatEvent, mergeMessages, validDraft } from "../src/viewmodel/chat";
import { FRIEND, FRIENDSHIP, ME, makeMessage, makeRequest } from "../test-support/fixtures";

describe("requests inbox", () => {
  it("splits one list by `to` and offers accept/decline on incoming, cancel on outgoing, only while pending", () => {
    const incoming = makeRequest();
    const outgoing = makeRequest({ id: "freq_FFFFFFFFFFFFFFFFFFFFFF", from: ME, to: FRIEND });
    const done = makeRequest({ id: "freq_GGGGGGGGGGGGGGGGGGGGGG", status: "accepted" });
    const rows = inboxRows([incoming, done, outgoing], ME);
    expect(rows.incoming.map((r) => r.id)).toEqual([incoming.id]);
    expect(rows.incoming[0]!.actions).toEqual(["accept", "decline"]);
    expect(rows.outgoing.map((r) => r.id)).toEqual([outgoing.id]);
    expect(rows.outgoing[0]!.actions).toEqual(["cancel"]);
    expect(rows.incoming[0]!.introText).toBe("Hi! I'd like to connect");
  });

  it("orders each side newest first", () => {
    const older = makeRequest({ id: "freq_HHHHHHHHHHHHHHHHHHHHHH", createdAt: "2026-12-15T10:00:00.000Z" });
    const newer = makeRequest({ id: "freq_IIIIIIIIIIIIIIIIIIIIII", createdAt: "2026-12-16T10:00:00.000Z" });
    expect(inboxRows([older, newer], ME).incoming.map((r) => r.id)).toEqual([newer.id, older.id]);
  });

  it("applies live request events immutably, replacing by id", () => {
    const empty: FriendRequest[] = [];
    const received = applyRequestEvent(empty, makeRequest(), ME);
    expect(received).toHaveLength(1);
    expect(empty).toHaveLength(0);
    const updated = applyRequestEvent(received, makeRequest({ status: "declined" }), ME);
    expect(updated).toHaveLength(1);
    expect(updated[0]!.status).toBe("declined");
  });

  it("ignores a request between two other accounts", () => {
    const other = makeRequest({ from: FRIEND, to: "acct_ZZZZZZZZZZZZZZZZZZZZZZ" });
    expect(applyRequestEvent([], other, ME)).toEqual([]);
  });
});

describe("chat view model", () => {
  const a = makeMessage("a", "2026-12-16T10:00:00.000Z");
  const b = makeMessage("b", "2026-12-16T10:01:00.000Z", FRIEND);

  it("orders messages and drops duplicates", () => {
    expect(mergeMessages([b], [a, b]).map((m) => m.id)).toEqual([a.id, b.id]);
  });

  it("adds a live chat.message only for the open friendship", () => {
    expect(applyChatEvent([a], FRIENDSHIP, b)).toHaveLength(2);
    const other = { ...b, friendshipId: "fshp_ZZZZZZZZZZZZZZZZZZZZZZ" };
    expect(applyChatEvent([a], FRIENDSHIP, other)).toEqual([a]);
  });

  it("validates drafts like the contract", () => {
    expect(validDraft("  hi  ")).toBe("hi");
    expect(validDraft("   ")).toBeNull();
    expect(validDraft("x".repeat(1001))).toBeNull();
  });
});
