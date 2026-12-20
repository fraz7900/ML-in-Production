// F-T-028-801. Run beside contracts.test.ts in an isolated copy of shared/src.
import { expect, it } from "vitest";
import { CallConsentOffer, ConsentReceipt, ServerEventV2 } from "./index.js";

const offer = {
  friendshipId: "fshp_" + "s".repeat(22),
  mine: true, mutual: false, warmedUp: true,
  receipt: "cr1_" + "a".repeat(341) + "A",
};
const eventId = "evt_" + "e".repeat(22);
const type = "consent.updated";

it("requires both the offer and event ID, and forbids a frame revision", () => {
  for (const frame of [
    { v: 2, type, eventId },
    { v: 2, type, offer },
    { v: 2, type, eventId, offer, revision: 1 },
  ]) expect(ServerEventV2.safeParse(frame).success).toBe(false);
});

it("accepts warmed non-mutual consent and requires a friendship ID", () => {
  expect(CallConsentOffer.parse(offer)).toStrictEqual(offer);
  expect(CallConsentOffer.safeParse({ ...offer, friendshipId: "invalid" }).success).toBe(false);
});

it("rejects an equals sign even at the right length with canonical last bits", () => {
  expect(ConsentReceipt.safeParse("cr1_" + "a".repeat(340) + "=A").success).toBe(false);
});
