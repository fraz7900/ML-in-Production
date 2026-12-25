import { describe, expect, it } from "vitest";
import type { z } from "zod";

import {
  callEligibility, CallKind, CallRefusalReason, callRingEligibility, CallStage, MAX_PRACTICE_CALL_MINUTES,
  MAX_TALK_REQUEST_TTL_SECONDS, newOpaqueId, PRACTICE_CALL_MINUTES, PracticeAcceptFacts, PracticeJoinFacts,
  PracticeOwnState, PracticeRequestFacts, PracticeSettings,
  PracticeTokenFacts, roomTokenEligibility, StandardPushPayload, TALK_PROMPTS, TALK_REQUEST_TTL_SECONDS, TalkCallView,
  TalkRefusalCode, TalkRequest, TalkRequestAction, talkRequestBindsCall, TalkRequestCreate, TalkRequestStatus, VoipPushPayload,
} from "./index.js";

const alice = newOpaqueId("acct");
const bob = newOpaqueId("acct");
const requestId = newOpaqueId("treq");
const callId = newOpaqueId("call");
const start = Date.parse("2026-12-23T10:00:00.000Z");
const at = (seconds: number) => new Date(start + seconds * 1000).toISOString();

const create = {
  kind: "practice", to: bob, language: "ur", promptId: "practice_together", idempotencyKey: "0b9d5c1e-6a53-4b0e-9d1a-6a2f3c4d5e6f",
};
const request = {
  id: requestId, kind: "practice", requester: alice, recipient: bob, language: "ur", promptId: "practice_short",
  status: "pending", createdAt: at(0), expiresAt: at(TALK_REQUEST_TTL_SECONDS),
};
const view = {
  id: callId, kind: "practice", requestId, caller: alice, callee: bob, language: "ur", state: "accepted",
  createdAt: at(0), endsAt: at(PRACTICE_CALL_MINUTES * 60),
};

const pair = {
  kindEnabled: true, blockedEitherWay: false, eitherSuspended: false, eitherRestricted: false,
  callerDeclaredAdult: true, calleeDeclaredAdult: true, bothEmailConfirmed: true,
};
const running = { ...pair, requesterIsParticipant: true, requestBindingValid: true, callAccepted: true, pastDeadline: false };
const pairReasons = {
  kindEnabled: "kind_disabled", blockedEitherWay: "blocked", eitherSuspended: "suspended", eitherRestricted: "restricted",
  callerDeclaredAdult: "not_adult", calleeDeclaredAdult: "not_adult", bothEmailConfirmed: "email_not_confirmed",
};
const runningReasons = {
  ...pairReasons, requesterIsParticipant: "not_participant", requestBindingValid: "binding_invalid",
  callAccepted: "not_accepted", pastDeadline: "past_deadline",
};
/** For each practice stage: facts that pass, and the reason expected when that one fact alone is wrong. */
const practice: Record<string, { schema: z.ZodObject; good: Record<string, boolean>; reasons: Record<string, string> }> = {
  request: {
    schema: PracticeRequestFacts,
    good: { ...pair, otherReachable: true, languageShared: true, withinLimits: true, eitherInLiveCall: false },
    reasons: {
      ...pairReasons, otherReachable: "not_reachable", languageShared: "language_not_shared", withinLimits: "over_limit",
      eitherInLiveCall: "busy",
    },
  },
  accept: {
    schema: PracticeAcceptFacts,
    good: {
      ...pair, actorIsRecipient: true, requestPending: true, requestExpired: false, requestBindingValid: true,
      otherReachable: true, languageShared: true, withinLimits: true, eitherInLiveCall: false,
    },
    reasons: {
      ...pairReasons, actorIsRecipient: "not_recipient", requestPending: "request_closed", requestExpired: "request_expired",
      requestBindingValid: "binding_invalid", otherReachable: "not_reachable", languageShared: "language_not_shared",
      withinLimits: "over_limit", eitherInLiveCall: "busy",
    },
  },
  token: {
    schema: PracticeTokenFacts, good: { ...running, sessionAllowed: true },
    reasons: { ...runningReasons, sessionAllowed: "other_session" },
  },
  join: {
    schema: PracticeJoinFacts, good: { ...running, identityBound: true, roomCurrent: true },
    reasons: { ...runningReasons, identityBound: "identity_invalid", roomCurrent: "room_outdated" },
  },
};
const stages = CallStage.options;

describe("talk contracts", () => {
  it("the talk routes have exactly five fixed refusal codes, and none names a cause in the other person", () => {
    expect([...TalkRefusalCode.options].sort()).toEqual([
      "day_limit", "email_not_confirmed", "not_available", "person_limit", "practice_off",
    ]);
    // The words that would tell the requester something about the other person exist for the server's log only.
    for (const hidden of ["blocked", "suspended", "restricted", "busy", "not_reachable", "language_not_shared", "over_limit"]) {
      expect(TalkRefusalCode.safeParse(hidden).success, hidden).toBe(false);
    }
  });

  it("my own practice state is one of three words and my own switch, and nothing else", () => {
    for (const state of ["ready", "practice_off", "email_not_confirmed"]) {
      for (const requestsOn of [true, false]) expect(PracticeOwnState.parse({ state, requestsOn })).toEqual({ state, requestsOn });
      expect(PracticeOwnState.safeParse({ state }).success).toBe(false);
      expect(PracticeOwnState.safeParse({ state, requestsOn: true, since: at(0) }).success).toBe(false);
    }
    // A fourth word could tell a barred person more than `practice_off` does (D-407).
    expect(PracticeOwnState.shape.state.options).toEqual(["ready", "practice_off", "email_not_confirmed"]);
    expect(PracticeOwnState.safeParse({ requestsOn: true }).success).toBe(false);
  });

  it("the switch for practice requests is one boolean and nothing else", () => {
    for (const requestsOn of [true, false]) expect(PracticeSettings.parse({ requestsOn })).toEqual({ requestsOn });
    for (const wrong of [{}, { requestsOn: null }, { requestsOn: "true" }, { requestsOn: true, state: "ready" }]) {
      expect(PracticeSettings.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
  });

  const valid: Array<[string, z.ZodType, Record<string, unknown>]> = [
    ["TalkRequestCreate", TalkRequestCreate, create],
    ["TalkRequest", TalkRequest, request],
    ["TalkRequestAction", TalkRequestAction, { requestId, action: "accept" }],
    ["TalkCallView", TalkCallView, view],
  ];

  it.each(valid)("%s accepts its example and rejects any extra key", (_name, schema, example) => {
    expect(schema.safeParse(example).success).toBe(true);
    for (const key of ["text", "message", "email", "ip", "deviceId", "location", "reason", "friendshipId", "token"]) {
      expect(schema.safeParse({ ...example, [key]: "x" }).success).toBe(false);
    }
  });

  it("pins the exact fields of everything that is sent (F-T-041-30)", () => {
    const keys = (schema: { shape: object }) => Object.keys(schema.shape).sort();
    expect(keys(TalkRequestCreate)).toEqual(["idempotencyKey", "kind", "language", "promptId", "to"]);
    expect(keys(TalkRequest)).toEqual([
      "callId", "createdAt", "expiresAt", "id", "kind", "language", "promptId", "recipient", "requester", "status",
    ]);
    expect(keys(TalkRequestAction)).toEqual(["action", "requestId"]);
    expect(keys(TalkCallView)).toEqual([
      "acceptedByThisSession", "callee", "caller", "createdAt", "endsAt", "id", "kind", "language", "requestId", "state",
    ]);
  });

  it("has only fixed prompts, whose one placeholder is the language", () => {
    for (const text of Object.values(TALK_PROMPTS)) expect(text.match(/\{\w+\}/g)).toEqual(["{language}"]);
    expect(TalkRequestCreate.safeParse({ ...create, promptId: "call me on 0300" }).success).toBe(false);
    expect(TalkRequest.safeParse({ ...request, promptId: "call me on 0300" }).success).toBe(false);
  });

  it("asks for a practice call only: friend and open cannot be requested", () => {
    for (const kind of ["friend", "open", "club", ""]) {
      expect(TalkRequestCreate.safeParse({ ...create, kind }).success).toBe(false);
      expect(TalkCallView.safeParse({ ...view, kind }).success).toBe(false);
    }
  });

  it("fixes the word lists and limits: changing one is a contract change", () => {
    expect(TalkRequestStatus.options).toEqual(["pending", "accepted", "cancelled", "closed"]);
    expect(TalkRequestAction.shape.action.options).toEqual(["accept", "decline", "cancel"]);
    expect(TalkCallView.shape.state.options).toEqual(["accepted", "ended"]);
    expect(CallKind.options).toEqual(["friend", "practice", "open"]);
    expect(CallStage.options).toEqual(["request", "accept", "ring", "token", "join"]);
    expect([TALK_REQUEST_TTL_SECONDS, MAX_TALK_REQUEST_TTL_SECONDS]).toEqual([60, 300]);
    expect([PRACTICE_CALL_MINUTES, MAX_PRACTICE_CALL_MINUTES]).toEqual([30, 60]);
    for (const idempotencyKey of [undefined, "", "again", alice]) {
      expect(TalkRequestCreate.safeParse({ ...create, idempotencyKey }).success).toBe(false);
    }
  });

  it("names the call exactly when the request is accepted", () => {
    for (const status of TalkRequestStatus.options) {
      expect([status, TalkRequest.safeParse({ ...request, status }).success]).toEqual([status, status !== "accepted"]);
      expect([status, TalkRequest.safeParse({ ...request, status, callId }).success]).toEqual([status, status === "accepted"]);
    }
    for (const other of ["call", requestId, alice, ""]) {
      expect(TalkRequest.safeParse({ ...request, status: "accepted", callId: other }).success).toBe(false);
    }
  });

  it("tells the asker one neutral word: no status names a decline, a block or an expiry", () => {
    for (const status of ["declined", "expired", "blocked", "busy", "not_available"]) {
      expect(TalkRequest.safeParse({ ...request, status }).success).toBe(false);
    }
  });

  it("bounds the open time of a request and the length of a call, exactly at the limit", () => {
    const requestUntil = (seconds: number) => TalkRequest.safeParse({ ...request, expiresAt: at(seconds) }).success;
    expect([0, MAX_TALK_REQUEST_TTL_SECONDS, MAX_TALK_REQUEST_TTL_SECONDS + 1].map(requestUntil)).toEqual([false, true, false]);
    const callUntil = (seconds: number) => TalkCallView.safeParse({ ...view, endsAt: at(seconds) }).success;
    const max = MAX_PRACTICE_CALL_MINUTES * 60;
    expect([0, max, max + 1].map(callUntil)).toEqual([false, true, false]);
  });

  it("is between two different people, is never ringing, and marks the accepting session only while accepted", () => {
    expect(TalkRequest.safeParse({ ...request, recipient: alice }).success).toBe(false);
    expect(TalkCallView.safeParse({ ...view, callee: alice }).success).toBe(false);
    expect(TalkCallView.safeParse({ ...view, state: "ringing" }).success).toBe(false);
    expect(TalkCallView.safeParse({ ...view, acceptedByThisSession: true }).success).toBe(true);
    expect(TalkCallView.safeParse({ ...view, state: "ended", acceptedByThisSession: false }).success).toBe(false);
  });

  it("has no VoIP push: a request can only be an ordinary push that carries its id", () => {
    expect(StandardPushPayload.safeParse({ kind: "talk.request.received", requestId }).success).toBe(true);
    expect(StandardPushPayload.safeParse({ kind: "talk.request.received", requestId, requester: alice }).success).toBe(false);
    expect(VoipPushPayload.safeParse({ kind: "talk.request.received", requestId }).success).toBe(false);
    for (const other of [undefined, "", "call me on 0300", callId, alice]) {
      expect(StandardPushPayload.safeParse({ kind: "talk.request.received", requestId: other }).success).toBe(false);
    }
  });

  it("binds a call to its request by id, kind and both people in their roles (F-T-041-21)", () => {
    const call = { requestId, kind: "practice", caller: alice, callee: bob };
    expect(talkRequestBindsCall(request, call)).toBe(true);
    // Accepting an old request's id must not use up a newer request between the same two people.
    expect(talkRequestBindsCall({ ...request, id: newOpaqueId("treq") }, call)).toBe(false);
    expect(talkRequestBindsCall(request, { ...call, kind: "open" })).toBe(false);
    expect(talkRequestBindsCall(request, { ...call, caller: bob, callee: alice })).toBe(false);
    expect(talkRequestBindsCall(request, { ...call, caller: newOpaqueId("acct") })).toBe(false);
    expect(talkRequestBindsCall(request, { ...call, callee: newOpaqueId("acct") })).toBe(false);
  });
});

describe("callEligibility", () => {
  it.each(Object.entries(practice))("practice %s: passes on good facts, and each wrong fact alone refuses", (stage, { schema, good, reasons }) => {
    expect(callEligibility({ kind: "practice", stage, facts: good })).toEqual({ eligible: true });
    expect(Object.keys(reasons).sort()).toEqual(Object.keys(good).sort());
    expect(Object.keys(schema.shape).sort()).toEqual(Object.keys(good).sort());
    for (const [fact, reason] of Object.entries(reasons)) {
      const facts = { ...good, [fact]: !good[fact] };
      expect([fact, callEligibility({ kind: "practice", stage, facts })]).toEqual([fact, { eligible: false, reason }]);
      expect(CallRefusalReason.safeParse(reason).success).toBe(true);
    }
  });

  it.each(Object.entries(practice))("practice %s: a missing, extra or non-boolean fact throws", (stage, { good }) => {
    for (const fact of Object.keys(good)) {
      const rest = Object.fromEntries(Object.entries(good).filter(([key]) => key !== fact));
      expect(() => callEligibility({ kind: "practice", stage, facts: rest })).toThrow();
      expect(() => callEligibility({ kind: "practice", stage, facts: { ...good, [fact]: "true" } })).toThrow();
    }
    expect(() => callEligibility({ kind: "practice", stage, facts: { ...good, areFriends: true } })).toThrow();
    expect(() => callEligibility({ kind: "practice", stage, facts: undefined })).toThrow();
  });

  it.each(["request", "accept"])("practice %s: when everything is wrong, the reasons come in the order of the list", (stage) => {
    const { good, reasons } = practice[stage]!;
    const order = [
      "actorIsRecipient", "requestPending", "requestExpired", "requestBindingValid", ...Object.keys(pair), "otherReachable",
      "languageShared", "withinLimits", "eitherInLiveCall",
    ].filter((fact) => fact in good);
    expect([...order].sort()).toEqual(Object.keys(good).sort());
    for (const [index, fact] of order.entries()) {
      const facts = Object.fromEntries(Object.entries(good).map(([name, value]) => [name, order.indexOf(name) < index ? value : !value]));
      expect([fact, callEligibility({ kind: "practice", stage, facts })]).toEqual([fact, { eligible: false, reason: reasons[fact] }]);
    }
  });

  it("names who is asking before it names anything about the pair", () => {
    const wrong = (stage: string, facts: string[]) => {
      const { good } = practice[stage]!;
      return callEligibility({ kind: "practice", stage, facts: { ...good, ...Object.fromEntries(facts.map((fact) => [fact, !good[fact]])) } });
    };
    const everyPairFact = Object.keys(pair);
    expect(wrong("accept", ["actorIsRecipient", "requestPending", "requestBindingValid", ...everyPairFact]))
      .toEqual({ eligible: false, reason: "not_recipient" });
    expect(wrong("token", ["requesterIsParticipant", "callAccepted", ...everyPairFact])).toEqual({ eligible: false, reason: "not_participant" });
    expect(wrong("join", ["requesterIsParticipant", "identityBound", ...everyPairFact])).toEqual({ eligible: false, reason: "not_participant" });
    // F-T-041-28: a wrong login session or identity never learns about the pair either.
    const everyCallFact = ["requestBindingValid", "callAccepted", "pastDeadline", ...everyPairFact];
    expect(wrong("token", ["sessionAllowed", ...everyCallFact])).toEqual({ eligible: false, reason: "other_session" });
    expect(wrong("join", ["identityBound", "roomCurrent", ...everyCallFact])).toEqual({ eligible: false, reason: "identity_invalid" });
    expect(wrong("request", [...everyPairFact, "eitherInLiveCall"])).toEqual({ eligible: false, reason: "kind_disabled" });
  });

  it("practice never rings, whatever the facts", () => {
    for (const facts of [undefined, practice.accept!.good, {}]) {
      expect(callEligibility({ kind: "practice", stage: "ring", facts })).toEqual({ eligible: false, reason: "ring_not_allowed" });
    }
  });

  it("refuses an unknown kind or stage before it looks at any fact, and open at every stage", () => {
    const everything = { ...practice.token!.good, areFriends: true, mutualConsent: true };
    for (const stage of [...stages, "nonsense"]) {
      for (const kind of ["club", "Friend", "PRACTICE", "", "friend ", "__proto__", "constructor"]) {
        expect(callEligibility({ kind, stage, facts: everything })).toEqual({ eligible: false, reason: "unknown_kind" });
      }
    }
    for (const kind of CallKind.options) {
      expect(callEligibility({ kind, stage: "rejoin", facts: everything })).toEqual({ eligible: false, reason: "unknown_stage" });
    }
    for (const stage of stages) {
      expect(callEligibility({ kind: "open", stage, facts: everything })).toEqual({ eligible: false, reason: "not_supported" });
    }
  });

  it("does not read the facts of an unknown kind, an unknown stage or open (F-T-041-30)", () => {
    for (const [kind, stage] of [["club", "token"], ["practice", "rejoin"], ["friend", "rejoin"], ["open", "token"]] as const) {
      const input = { kind, stage, get facts(): unknown { throw new Error("facts were read"); } };
      expect(callEligibility(input).eligible).toBe(false);
    }
  });

  it("keeps the order of a friend call's reasons when several facts are wrong at once (F-T-041-30)", () => {
    const facts: Record<string, boolean> = {
      areFriends: false, blockedEitherWay: true, eitherSuspended: true, callerDeclaredAdult: false, calleeDeclaredAdult: false,
      warmedUp: false, mutualConsent: false, calleeReceivesCalls: false, calleeInQuietHours: true,
    };
    const seen: string[] = [];
    // Correct the facts one after the other: each time the next reason must show.
    for (const fact of Object.keys(facts)) {
      const decision = callEligibility({ kind: "friend", stage: "ring", facts });
      seen.push(decision.eligible ? "eligible" : decision.reason);
      facts[fact] = !facts[fact];
    }
    expect(seen).toEqual([
      "not_friends", "blocked", "suspended", "not_adult", "not_adult", "not_warmed_up", "no_mutual_consent", "receiving_off", "quiet_hours",
    ]);
    expect(callEligibility({ kind: "friend", stage: "ring", facts })).toEqual({ eligible: true });
  });

  it("decides friend calls exactly as the two friend rules do, for every combination of facts", () => {
    const flags = <K extends string>(keys: readonly K[], bits: number) =>
      Object.fromEntries(keys.map((key, index) => [key, Boolean(bits & (1 << index))])) as Record<K, boolean>;
    const relationship = [
      "areFriends", "mutualConsent", "blockedEitherWay", "callerDeclaredAdult", "calleeDeclaredAdult", "eitherSuspended", "warmedUp",
    ] as const;
    const ringKeys = [...relationship, "calleeReceivesCalls", "calleeInQuietHours"] as const;
    for (let bits = 0; bits < 1 << ringKeys.length; bits += 1) {
      const facts = flags(ringKeys, bits);
      const expected = callRingEligibility(facts);
      expect(callEligibility({ kind: "friend", stage: "ring", facts })).toEqual(expected);
      expect(callEligibility({ kind: "friend", stage: "accept", facts })).toEqual(expected);
    }
    const tokenKeys = [...relationship, "requesterIsParticipant"] as const;
    for (const callState of ["ringing", "accepted", "declined", "expired", "cancelled", "ended"] as const) {
      for (let bits = 0; bits < 1 << tokenKeys.length; bits += 1) {
        const facts = { ...flags(tokenKeys, bits), callState };
        const expected = roomTokenEligibility(facts);
        expect(callEligibility({ kind: "friend", stage: "token", facts })).toEqual(expected);
        expect(callEligibility({ kind: "friend", stage: "join", facts })).toEqual(expected);
      }
    }
    expect(callEligibility({ kind: "friend", stage: "request", facts: {} })).toEqual({ eligible: false, reason: "not_supported" });
  });

  it("never lets one kind's facts pass for another", () => {
    const ring = {
      areFriends: true, mutualConsent: true, blockedEitherWay: false, callerDeclaredAdult: true, calleeDeclaredAdult: true,
      eitherSuspended: false, warmedUp: true, calleeReceivesCalls: true, calleeInQuietHours: false,
    };
    expect(() => callEligibility({ kind: "practice", stage: "accept", facts: ring })).toThrow();
    expect(() => callEligibility({ kind: "friend", stage: "accept", facts: practice.accept!.good })).toThrow();
    expect(() => callEligibility({ kind: "practice", stage: "join", facts: practice.token!.good })).toThrow();
  });
});
