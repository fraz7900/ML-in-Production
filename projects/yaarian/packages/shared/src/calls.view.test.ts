import { describe, expect, it } from "vitest";

import * as shared from "./index.js";
import {
  Call,
  CALL_RING_TIMEOUT_SECONDS,
  CallAction,
  CallState,
  CallView,
  CALL_VIEW_HEADER,
  CALL_VIEW_HEADER_VALUE,
  MAX_CALL_RING_TIMEOUT_SECONDS,
  RingingCall,
  ServerEvent,
  SIGNALING_PROTOCOL_VERSION,
  VoipPushPayload,
} from "./index.js";

/**
 * T-014 Contract A (D-112, accept-marker-design.md Part A): the REST-only `acceptedByThisSession` marker.
 * Expand step only: the marker is optional and appears on an accepted call, in the REST view only.
 */

// Low-entropy fixtures on purpose (detect-secrets runs over the repo).
const id = (prefix: string, ch: string) => `${prefix}_${ch.repeat(22)}`;
const alice = id("acct", "a");
const bob = id("acct", "b");
const callId = id("call", "c");
const friendshipId = id("fshp", "s");
const eventId = id("evt", "e");
const ts = "2026-12-17T00:00:00Z";
const later = "2026-12-17T00:00:30Z";

const baseCall = {
  id: callId,
  friendshipId,
  caller: alice,
  callee: bob,
  state: "ringing",
  createdAt: ts,
  ringExpiresAt: later,
};
const acceptedCall = { ...baseCall, state: "accepted" };
const NON_ACCEPTED_STATES = ["ringing", "declined", "expired", "cancelled", "ended"] as const;

describe("Call-View capability header constants", () => {
  it("names the header and its one value as the design fixes them", () => {
    expect(CALL_VIEW_HEADER).toBe("Call-View");
    expect(CALL_VIEW_HEADER_VALUE).toBe("2");
  });
});

describe("CallView: accepted-call marker (A1)", () => {
  it("accepts every Call unchanged, with the marker absent, in every state", () => {
    for (const state of CallState.options) {
      const value = { ...baseCall, state };
      expect(CallView.parse(value), state).toEqual(Call.parse(value));
    }
  });

  it.each([true, false])("accepts acceptedByThisSession=%s on an accepted call", (marker) => {
    const value = { ...acceptedCall, acceptedByThisSession: marker };
    expect(CallView.parse(value)).toEqual(value);
  });

  it.each(NON_ACCEPTED_STATES)("rejects the marker on a %s call, even false", (state) => {
    for (const marker of [true, false]) {
      const value = { ...baseCall, state, acceptedByThisSession: marker };
      expect(CallView.safeParse(value).success, `${state} ${marker}`).toBe(false);
    }
  });

  it("does not require the marker on an accepted call during expansion", () => {
    expect(CallView.safeParse(acceptedCall).success).toBe(true);
  });

  it("accepts only a real boolean: no coercion, null, number, string, array or object", () => {
    const notBooleans: unknown[] = [null, 0, 1, "true", "false", "", "1", [], [true], {}, { value: true }];
    for (const marker of notBooleans) {
      const value = { ...acceptedCall, acceptedByThisSession: marker };
      expect(CallView.safeParse(value).success, JSON.stringify(marker)).toBe(false);
    }
  });

  it("accepts no identifier-shaped value in the marker", () => {
    const identifierShaped = [
      `yr1_${"t".repeat(43)}`,
      id("acct", "a"),
      id("cp", "p"),
      "123e4567-e89b-42d3-a456-426614174000",
      "a".repeat(64),
      "ABCD-1234",
    ];
    for (const marker of identifierShaped) {
      const value = { ...acceptedCall, acceptedByThisSession: marker };
      expect(CallView.safeParse(value).success, marker).toBe(false);
    }
  });

  it("is strict: no session, device, install, token or digest key can ride along", () => {
    const forbiddenKeys = [
      "sessionId",
      "session",
      "tokenHash",
      "acceptSessionDigest",
      "accept_session_digest",
      "digest",
      "deviceId",
      "installId",
      "acceptedBy",
      "acceptedBySession",
      "acceptedByDevice",
      "winner",
      "ip",
      "unexpected",
    ];
    for (const key of forbiddenKeys) {
      for (const marker of [undefined, true]) {
        const value = { ...acceptedCall, ...(marker === undefined ? {} : { acceptedByThisSession: marker }), [key]: "x" };
        expect(CallView.safeParse(value).success, key).toBe(false);
      }
    }
  });

  it("keeps both Call refinements", () => {
    expect(CallView.safeParse({ ...acceptedCall, callee: alice }).success).toBe(false);
    expect(CallView.safeParse({ ...acceptedCall, acceptedByThisSession: true, callee: alice }).success).toBe(false);
    expect(CallView.safeParse({ ...acceptedCall, ringExpiresAt: ts }).success).toBe(false);
    expect(CallView.safeParse({ ...acceptedCall, ringExpiresAt: "2026-12-16T00:00:00Z" }).success).toBe(false);
    const max = `2026-12-17T00:0${MAX_CALL_RING_TIMEOUT_SECONDS / 60}:00.000Z`;
    expect(CallView.safeParse({ ...acceptedCall, ringExpiresAt: max }).success).toBe(true);
    const over = `2026-12-17T00:0${MAX_CALL_RING_TIMEOUT_SECONDS / 60}:00.001Z`;
    expect(CallView.safeParse({ ...acceptedCall, acceptedByThisSession: false, ringExpiresAt: over }).success).toBe(
      false,
    );
  });

  it("requires every base Call field", () => {
    for (const key of Object.keys(acceptedCall)) {
      const incomplete = Object.fromEntries(Object.entries(acceptedCall).filter(([field]) => field !== key));
      expect(CallView.safeParse({ ...incomplete, acceptedByThisSession: true }).success, key).toBe(false);
    }
  });
});

describe("the marker never reaches the delivery, action or push contracts", () => {
  const marked = { ...acceptedCall, acceptedByThisSession: true };

  it("Call and RingingCall (the delivery shapes) still reject the marker", () => {
    for (const marker of [true, false]) {
      expect(Call.safeParse({ ...acceptedCall, acceptedByThisSession: marker }).success).toBe(false);
      expect(Call.safeParse({ ...baseCall, acceptedByThisSession: marker }).success).toBe(false);
      expect(RingingCall.safeParse({ ...baseCall, acceptedByThisSession: marker }).success).toBe(false);
    }
  });

  it("CallAction takes no marker or other client-supplied winner", () => {
    expect(CallAction.safeParse({ callId, action: "accept" }).success).toBe(true);
    for (const key of ["acceptedByThisSession", "sessionId", "acceptKey", "idempotencyKey"]) {
      expect(CallAction.safeParse({ callId, action: "accept", [key]: true }).success, key).toBe(false);
    }
  });

  it("no server event carries the marker, on the ringing call or the accepted event", () => {
    const env = { v: SIGNALING_PROTOCOL_VERSION, eventId };
    const ringing = { ...env, type: "call.ringing", call: baseCall };
    expect(ServerEvent.safeParse(ringing).success).toBe(true);
    expect(ServerEvent.safeParse({ ...ringing, call: { ...baseCall, acceptedByThisSession: false } }).success).toBe(false);
    expect(ServerEvent.safeParse({ ...ringing, call: marked }).success).toBe(false);
    const accepted = { ...env, type: "call.accepted", callId };
    expect(ServerEvent.safeParse(accepted).success).toBe(true);
    for (const marker of [true, false]) {
      expect(ServerEvent.safeParse({ ...accepted, acceptedByThisSession: marker }).success).toBe(false);
      expect(ServerEvent.safeParse({ ...accepted, call: { ...acceptedCall, acceptedByThisSession: marker } }).success).toBe(
        false,
      );
    }
  });

  it("the VoIP push payload carries no marker", () => {
    const push = { kind: "call.ringing", callId, friendshipId, callerHandle: "chai_lover", ringExpiresAt: later };
    expect(VoipPushPayload.safeParse(push).success).toBe(true);
    expect(VoipPushPayload.safeParse({ ...push, acceptedByThisSession: false }).success).toBe(false);
  });
});

describe("existing call exports are unchanged (expand only)", () => {
  it("still exports every pre-existing calls.ts name", () => {
    const preExisting = [
      "CALL_RING_TIMEOUT_SECONDS",
      "MAX_CALL_RING_TIMEOUT_SECONDS",
      "ROOM_TOKEN_TTL_SECONDS",
      "CallState",
      "CallEndReason",
      "CallRequest",
      "CallAction",
      "Call",
      "RingingCall",
      "ringIsLive",
      "RoomTokenRequest",
      "LiveKitJwt",
      "canonicalLiveKitOrigin",
      "liveKitServerUrlSchema",
      "LiveKitServerUrl",
      "roomTokenResponseSchema",
      "RoomTokenResponse",
      "CallParticipantIdentity",
      "RoomParticipantClaims",
      "CallIneligibleReason",
      "CallRingFacts",
      "callRingEligibility",
      "RoomTokenFacts",
      "roomTokenEligibility",
    ];
    for (const name of preExisting) expect(shared, name).toHaveProperty(name);
  });

  it("the call states are exactly the six existing ones", () => {
    expect([...CallState.options].sort()).toEqual(
      ["accepted", "cancelled", "declined", "ended", "expired", "ringing"].sort(),
    );
    expect(CALL_RING_TIMEOUT_SECONDS).toBe(60);
    expect(MAX_CALL_RING_TIMEOUT_SECONDS).toBe(120);
  });

  it("Call keeps its refinement messages and strictness", () => {
    expect(Call.parse(baseCall)).toEqual(baseCall);
    const same = Call.safeParse({ ...baseCall, callee: alice });
    expect(same.success).toBe(false);
    expect(same.error?.issues.map((issue) => issue.message)).toEqual(["caller and callee must differ"]);
    const window = Call.safeParse({ ...baseCall, ringExpiresAt: ts });
    expect(window.error?.issues[0]?.message).toMatch(/^ring window must be positive and at most 120 s/);
    expect(Call.safeParse({ ...baseCall, unexpected: 1 }).success).toBe(false);
    expect(RingingCall.safeParse({ ...baseCall, state: "accepted" }).success).toBe(false);
  });
});
