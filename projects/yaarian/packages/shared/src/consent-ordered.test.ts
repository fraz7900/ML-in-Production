import { describe, expect, it } from "vitest";

import * as shared from "./index.js";

// Low-entropy fixtures on purpose (detect-secrets runs over the repo).
const friendshipId = `fshp_${"s".repeat(22)}`;
const eventId = `evt_${"e".repeat(22)}`;
const receipt = `cr1_${"a".repeat(341)}A`;
const writer = "3b241101-e2bb-4255-8caf-4136c566a962";
const op = "6f1b9a2e-0c4d-4e8f-9a1b-2c3d4e5f6a7b";

const update = { friendshipId, enabled: true, writer, op, writeSeq: 1, base: 0, era: 1 };
const v2Offer = { friendshipId, mine: true, mutual: true, warmedUp: true, receipt };
const offer = { ...v2Offer, era: 1, ownVersion: 0 };
const conflict = { error: "conflict", reason: "sequence", high: 3, ownVersion: 2, era: 1 };

describe("v3 ordered consent update", () => {
  it("accepts a valid update, including an OFF with base 0", () => {
    expect(shared.OrderedConsentUpdate.parse(update)).toEqual(update);
    const off = { ...update, enabled: false, base: 0 };
    expect(shared.OrderedConsentUpdate.parse(off)).toEqual(off);
  });

  it.each([
    ["writeSeq 0", { writeSeq: 0 }],
    ["fractional writeSeq", { writeSeq: 1.5 }],
    ["unsafe writeSeq", { writeSeq: Number.MAX_SAFE_INTEGER + 1 }],
    ["negative base", { base: -1 }],
    ["era 0", { era: 0 }],
    ["non-v4 writer", { writer: "3b241101-e2bb-1255-8caf-4136c566a962" }],
    ["writer that is not a UUID", { writer: "device-123" }],
    ["non-v4 op", { op: "6f1b9a2e-0c4d-1e8f-9a1b-2c3d4e5f6a7b" }],
    ["a bad friendship id", { friendshipId: "fshp_short" }],
  ])("rejects %s", (_reason, changes) => {
    expect(shared.OrderedConsentUpdate.safeParse({ ...update, ...changes }).success).toBe(false);
  });

  it.each(["base", "era"])("rejects an unsafe %s", (key) => {
    expect(shared.OrderedConsentUpdate.safeParse({ ...update, [key]: Number.MAX_SAFE_INTEGER + 1 }).success).toBe(false);
  });

  it("extends the v2 update shape", () => {
    for (const key of Object.keys(shared.CallConsentUpdate.shape)) {
      expect(Object.keys(shared.OrderedConsentUpdate.shape)).toContain(key);
    }
  });

  it("accepts the largest safe counters", () => {
    const max = { ...update, writeSeq: Number.MAX_SAFE_INTEGER, base: Number.MAX_SAFE_INTEGER };
    expect(shared.OrderedConsentUpdate.parse(max)).toEqual(max);
  });

  it("names the writer header in lower case", () => {
    expect(shared.CONSENT_WRITER_HEADER).toBe("consent-writer");
    expect(shared.ConsentNonce.parse(writer)).toBe(writer);
  });
});

describe("v3 ordered consent offer and reply", () => {
  it("accepts offers and keeps the v2 projection rules", () => {
    expect(shared.OrderedConsentOffer.parse(offer)).toEqual(offer);
    const off = { ...offer, mine: false, mutual: false, warmedUp: false };
    expect(shared.OrderedConsentOffer.parse(off)).toEqual(off);
    expect(shared.OrderedConsentOffer.safeParse({ ...offer, mine: false }).success).toBe(false);
    expect(shared.OrderedConsentOffer.safeParse({ ...offer, mutual: false, warmedUp: false }).success).toBe(false);
  });

  it.each([
    ["era 0", { era: 0 }],
    ["negative ownVersion", { ownVersion: -1 }],
    ["unsafe ownVersion", { ownVersion: Number.MAX_SAFE_INTEGER + 1 }],
    ["fractional ownVersion", { ownVersion: 0.5 }],
    ["a revision", { revision: 1 }],
    ["an echoed writer", { writer }],
    ["an echoed op", { op }],
  ])("rejects an offer carrying %s", (_reason, changes) => {
    expect(shared.OrderedConsentOffer.safeParse({ ...offer, ...changes }).success).toBe(false);
  });

  it("wraps the offer with the writer's high mark", () => {
    const reply = { offer, high: 0 };
    expect(shared.OrderedConsentReply.parse(reply)).toEqual(reply);
    expect(shared.OrderedConsentReply.safeParse({ offer, high: -1 }).success).toBe(false);
    expect(shared.OrderedConsentReply.safeParse({ offer, high: Number.MAX_SAFE_INTEGER + 1 }).success).toBe(false);
    expect(shared.OrderedConsentReply.safeParse({ offer: v2Offer, high: 0 }).success).toBe(false);
    expect(shared.OrderedConsentReply.safeParse({ offer }).success).toBe(false);
  });
});

describe("v3 ordered consent conflict", () => {
  it("accepts exactly the five reasons, with warmup only as not_warmed_up", () => {
    expect([...shared.OrderedConsentConflictReason.options].sort()).toEqual(
      ["duplicate", "era", "sequence", "unseen", "warmup"],
    );
    for (const reason of ["duplicate", "sequence", "unseen", "era"]) {
      expect(shared.OrderedConsentConflict.parse({ ...conflict, reason })).toEqual({ ...conflict, reason });
      expect(shared.OrderedConsentConflict.safeParse({ ...conflict, reason, error: "not_warmed_up" }).success)
        .toBe(false);
    }
    const warm = { ...conflict, error: "not_warmed_up", reason: "warmup" };
    expect(shared.OrderedConsentConflict.parse(warm)).toEqual(warm);
    expect(shared.OrderedConsentConflict.safeParse({ ...warm, error: "conflict" }).success).toBe(false);
  });

  it.each([
    ["an unknown reason", { reason: "stale" }],
    ["an unknown error", { error: "invalid_request" }],
    ["negative high", { high: -1 }],
    ["unsafe high", { high: Number.MAX_SAFE_INTEGER + 1 }],
    ["unsafe ownVersion", { ownVersion: Number.MAX_SAFE_INTEGER + 1 }],
    ["era 0", { era: 0 }],
    ["an echoed writer", { writer }],
  ])("rejects a conflict with %s", (_reason, changes) => {
    expect(shared.OrderedConsentConflict.safeParse({ ...conflict, ...changes }).success).toBe(false);
  });
});

describe("strictness and v2 coexistence", () => {
  it.each([
    ["OrderedConsentUpdate", update],
    ["OrderedConsentOffer", offer],
    ["OrderedConsentReply", { offer, high: 0 }],
    ["OrderedConsentConflict", conflict],
  ] as const)("%s rejects unknown keys and requires every field", (name, example) => {
    const schema = shared[name];
    expect(schema.safeParse({ ...example, extra: true }).success).toBe(false);
    for (const key of Object.keys(example)) {
      const missing = Object.fromEntries(Object.entries(example).filter(([k]) => k !== key));
      expect(schema.safeParse(missing).success, key).toBe(false);
    }
  });

  it("keeps v2 and v3 shapes apart in both directions", () => {
    expect(shared.CallConsentOffer.safeParse(offer).success).toBe(false);
    expect(shared.OrderedConsentOffer.safeParse(v2Offer).success).toBe(false);
    expect(shared.CallConsentUpdate.safeParse(update).success).toBe(false);
    expect(shared.OrderedConsentUpdate.safeParse({ friendshipId, enabled: true }).success).toBe(false);
    expect(shared.CallConsentOffer.parse(v2Offer)).toEqual(v2Offer);
  });
});

describe("yaarian.v3 events", () => {
  it("has the same event types as v1 and v2", () => {
    const types = (union: { options: readonly { shape: { type: { value: string } } }[] }) =>
      union.options.map((option) => option.shape.type.value).sort();
    expect(types(shared.ServerEventV3)).toEqual(types(shared.ServerEventV2));
    expect(shared.SIGNALING_PROTOCOL_VERSION_V3).toBe(3);
  });

  it("carries only the ordered offer on consent.updated", () => {
    const event = { v: 3, eventId, type: "consent.updated", offer };
    expect(shared.ServerEventV3.parse(event)).toEqual(event);
    expect(shared.ServerEventV3.safeParse({ ...event, offer: v2Offer }).success).toBe(false);
    expect(shared.ServerEventV3.safeParse({ ...event, v: 2 }).success).toBe(false);
    expect(shared.ServerEventV3.safeParse({ ...event, extra: true }).success).toBe(false);
    expect(shared.ServerEventV2.safeParse(event).success).toBe(false);
  });

  it("rejects a consent frame with v missing or set to 1", () => {
    const event = { v: 3, eventId, type: "consent.updated", offer };
    expect(shared.ServerEventV3.safeParse({ ...event, v: 1 }).success).toBe(false);
    const unversioned = Object.fromEntries(Object.entries(event).filter(([key]) => key !== "v"));
    expect(shared.ServerEventV3.safeParse(unversioned).success).toBe(false);
  });

  it("re-versions a non-consent event", () => {
    const v2 = { v: 2, eventId, type: "block.applied", accountId: `acct_${"b".repeat(22)}` };
    expect(shared.ServerEventV2.parse(v2)).toEqual(v2);
    expect(shared.ServerEventV3.parse({ ...v2, v: 3 })).toEqual({ ...v2, v: 3 });
    expect(shared.ServerEventV3.safeParse(v2).success).toBe(false);
  });
});

describe("versioned fixtures", () => {
  it("parses every fixture with its schema", () => {
    const f = shared.orderedConsentFixtures;
    expect(f.version).toBe(shared.ORDERED_CONSENT_FIXTURES_VERSION);
    expect(shared.OrderedConsentUpdate.parse(f.update)).toEqual(f.update);
    expect(shared.OrderedConsentOffer.parse(f.offer)).toEqual(f.offer);
    expect(shared.OrderedConsentReply.parse(f.reply)).toEqual(f.reply);
    expect(shared.OrderedConsentConflict.parse(f.conflict)).toEqual(f.conflict);
    expect(shared.ServerEventV3.parse(f.event)).toEqual(f.event);
  });

  it("is frozen", () => {
    expect(Object.isFrozen(shared.orderedConsentFixtures)).toBe(true);
    expect(Object.isFrozen(shared.orderedConsentFixtures.offer)).toBe(true);
  });
});
