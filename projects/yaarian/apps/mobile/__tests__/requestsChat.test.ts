import { applyRequestEvent, inboxRows, EMPTY_INBOX } from "../src/viewmodel/requests";
import { applyChatEvent, mergeMessages, validDraft } from "../src/viewmodel/chat";
import { FRIEND, FRIENDSHIP, ME, makeMessage, makeRequest } from "../test-support/fixtures";

describe("requests inbox", () => {
  it("offers accept/decline on incoming and cancel on outgoing, only while pending", () => {
    const incoming = makeRequest();
    const outgoing = makeRequest({ id: "freq_FFFFFFFFFFFFFFFFFFFFFF", from: ME, to: FRIEND });
    const done = makeRequest({ id: "freq_GGGGGGGGGGGGGGGGGGGGGG", status: "accepted" });
    const rows = inboxRows({ incoming: [incoming, done], outgoing: [outgoing] });
    expect(rows.incoming).toHaveLength(1);
    expect(rows.incoming[0]!.actions).toEqual(["accept", "decline"]);
    expect(rows.outgoing[0]!.actions).toEqual(["cancel"]);
    expect(rows.incoming[0]!.introText).toBe("Hi! I'd like to connect");
  });

  it("applies live request events immutably to the right side", () => {
    const received = applyRequestEvent(EMPTY_INBOX, makeRequest(), ME);
    expect(received.incoming).toHaveLength(1);
    expect(EMPTY_INBOX.incoming).toHaveLength(0);
    const updated = applyRequestEvent(received, makeRequest({ status: "declined" }), ME);
    expect(updated.incoming).toHaveLength(1);
    expect(updated.incoming[0]!.status).toBe("declined");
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
