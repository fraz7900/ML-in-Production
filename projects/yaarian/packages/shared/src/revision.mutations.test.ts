// F-T-028-203 (T-028.3 Astra round 2): mutation-killing tests, copied unedited from
// ship/reports/review-artifacts/T-028/s1-r2-astra-revision.test.ts.
import { expect, it } from "vitest";
import { projectConsentState, ServerEvent } from "./index.js";

const id = "fshp_" + "s".repeat(22);
const envelope = { v: 1, eventId: "evt_" + "e".repeat(22) };
const settings = { receiveCalls: false, quietHours: null };
const state = { friendshipId: id, mine: false, mutual: false, warmedUp: true, revision: 7 };

it("keeps the same supplied viewer revision and projection across hidden friend toggles", () => {
  for (const friend of [false, true]) {
    expect(projectConsentState(id, false, friend, true, 7)).toStrictEqual(state);
    expect(projectConsentState(id, false, friend, true)).not.toHaveProperty("revision");
  }
});

it("keeps the consent revision on the wire and rejects unknown or invalid fields", () => {
  const frame = { ...envelope, type: "consent.updated", state };
  expect(ServerEvent.parse(frame)).toStrictEqual(frame);
  expect(ServerEvent.safeParse({ ...frame, extra: 1 }).success).toBe(false);
  expect(ServerEvent.safeParse({ ...frame, state: { ...state, friendRevision: 1 } }).success).toBe(false);
  expect(ServerEvent.safeParse({ ...frame, state: { ...state, revision: 0 } }).success).toBe(false);
});

it("accepts unversioned settings in expand and rejects extra nested fields", () => {
  const frame = { ...envelope, type: "call_settings.updated", settings };
  expect(ServerEvent.parse(frame)).toStrictEqual(frame);
  expect(ServerEvent.safeParse({ ...frame, settings: { ...settings, revision: 1, extra: 1 } }).success).toBe(false);
});
