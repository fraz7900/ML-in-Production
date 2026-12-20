// T-028 slice 1c (PR #80, head a7edf81) Opus second review: reproduction for F-T-028-1301 and F-T-028-1302.
// Copy into projects/yaarian/packages/shared/src/ and run `npx vitest run src/s1c-opus-offer-states.test.ts`.
// At a7edf81 every test here passes. Each test fails under a mutation that the committed contract tests miss
// (see s1c-opus-mutation-results.txt): M1 (mine === mutual), M2 (warmedUp === mine), M4 (alphabet allows "/").
import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import * as shared from "./index.js";

const friendshipId = `fshp_${"s".repeat(22)}`;
const eventId = `evt_${"e".repeat(22)}`;
const receipt = `cr1_${"a".repeat(341)}A`;

describe("F-T-028-1301: every valid consent projection is accepted as an offer", () => {
  // The four states allowed by both refinements. The committed tests accept only (T,T,T) and (F,F,F).
  it.each([
    [false, false, false],
    [false, false, true], // warmed up, not opted in (the usual state after warm-up)
    [true, false, true], // opted in, waiting for the friend
    [true, true, true],
  ])("mine=%s mutual=%s warmedUp=%s", (mine, mutual, warmedUp) => {
    const offer = { friendshipId, mine, mutual, warmedUp, receipt };
    expect(shared.CallConsentOffer.parse(offer)).toEqual(offer);
    const event = { v: 2, eventId, type: "consent.updated", offer };
    expect(shared.ServerEventV2.parse(event)).toEqual(event);
  });
});

describe("F-T-028-1302: receipt alphabet is exactly base64url", () => {
  it.each(["/", "=", ".", "~"])("rejects %s inside the payload", (char) => {
    expect(shared.ConsentReceipt.safeParse(`cr1_${char}${"a".repeat(340)}A`).success).toBe(false);
  });

  it("accepts the base64url encoding of 256 random bytes and decodes back to 256 bytes", () => {
    for (let i = 0; i < 2000; i += 1) {
      const bytes = randomBytes(256);
      const value = `cr1_${bytes.toString("base64url")}`;
      expect(shared.ConsentReceipt.parse(value)).toBe(value);
      expect(Buffer.from(value.slice(4), "base64url").equals(bytes)).toBe(true);
    }
  });
});
