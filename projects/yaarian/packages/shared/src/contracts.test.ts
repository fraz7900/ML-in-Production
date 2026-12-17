import { describe, expect, it } from "vitest";
import type { z } from "zod";

import * as shared from "./index.js";
import type { CallIneligibleReason, CallRingFacts, Eligibility, RoomTokenFacts } from "./index.js";
import {
  Block,
  Call,
  CallAction,
  CallConsentState,
  CallConsentUpdate,
  CallRequest,
  callRingEligibility,
  CallSettings,
  ChatMessage,
  DiscoveryPage,
  DiscoveryQuery,
  DisplayHandle,
  FriendRequest,
  FriendRequestAction,
  FriendRequestCreate,
  Friendship,
  InterestSlug,
  isWithinQuietHours,
  LiveKitServerUrl,
  roomTokenResponseSchema,
  newOpaqueId,
  CallParticipantIdentity,
  ringIsLive,
  ProfileCard,
  projectConsentState,
  RegisterRequest,
  RegisterResponse,
  Report,
  RoomParticipantClaims,
  roomTokenEligibility,
  RoomTokenRequest,
  RoomTokenResponse,
  SendChatMessage,
  SERVER_EVENT_TYPES,
  ServerEvent,
  SIGNALING_PROTOCOL_VERSION,
  StandardPushPayload,
  VoipPushPayload,
} from "./index.js";

// Low-entropy fixtures on purpose (detect-secrets runs over the repo).
const id = (prefix: string, ch: string) => `${prefix}_${ch.repeat(22)}`;
const alice = id("acct", "a");
const bob = id("acct", "b");
const requestId = id("freq", "f");
const friendshipId = id("fshp", "s");
const messageId = id("msg", "m");
const callId = id("call", "c");
const eventId = id("evt", "e");
const ts = "2026-12-17T00:00:00Z";
const later = "2026-12-17T00:00:30Z";
const sessionToken = `yr1_${"t".repeat(43)}`;
const jwt = "aaaa.bbbb.cccc";
const installId = "123e4567-e89b-42d3-a456-426614174000";
const env = { v: SIGNALING_PROTOCOL_VERSION, eventId };

const friendRequest = {
  id: requestId,
  from: alice,
  to: bob,
  intro: "Hi, also into cricket!",
  status: "pending",
  createdAt: ts,
  expiresAt: later,
};
const call = {
  id: callId,
  friendshipId,
  caller: alice,
  callee: bob,
  state: "ringing",
  createdAt: ts,
  ringExpiresAt: later,
};
const chatMessage = { id: messageId, friendshipId, from: alice, text: "salaam!", sentAt: ts };

/** Every client-visible object contract with a valid example. */
const valid: Array<[string, z.ZodType, Record<string, unknown>]> = [
  [
    "RegisterRequest",
    RegisterRequest,
    {
      installId,
      clientVersion: "1.0.0",
      handle: "chai_lover",
      declaredAdult: true,
      acceptedTermsVersion: "2026-12-01",
    },
  ],
  [
    "RegisterResponse",
    RegisterResponse,
    { accountId: alice, handle: "chai_lover", sessionToken, expiresAt: later, ageAssurance: "declared" },
  ],
  [
    "ProfileCard",
    ProfileCard,
    { accountId: bob, handle: "Bilal_99", interests: ["cricket"], languages: ["ur", "en"] },
  ],
  ["DiscoveryQuery", DiscoveryQuery, { interests: ["cricket"], languages: [], limit: 20 }],
  ["DiscoveryPage", DiscoveryPage, { items: [], nextCursor: null }],
  ["FriendRequestCreate", FriendRequestCreate, { to: bob, intro: "Hi!" }],
  ["FriendRequest", FriendRequest, friendRequest],
  ["FriendRequestAction", FriendRequestAction, { requestId, action: "accept" }],
  ["Friendship", Friendship, { id: friendshipId, friend: bob, friendHandle: "Bilal_99", since: ts }],
  ["SendChatMessage", SendChatMessage, { friendshipId, text: "salaam!" }],
  ["ChatMessage", ChatMessage, chatMessage],
  ["CallConsentUpdate", CallConsentUpdate, { friendshipId, enabled: true }],
  ["CallConsentState", CallConsentState, { friendshipId, mine: true, mutual: false }],
  ["CallSettings", CallSettings, { receiveCalls: true, quietHours: { startUtcMinute: 1200, endUtcMinute: 60 } }],
  ["CallRequest", CallRequest, { friendshipId }],
  ["CallAction", CallAction, { callId, action: "accept" }],
  ["Call", Call, call],
  ["RoomTokenRequest", RoomTokenRequest, { callId }],
  ["RoomTokenResponse", RoomTokenResponse, { token: jwt, serverUrl: "wss://lk.example.org", expiresAt: later }],
  [
    "RoomParticipantClaims",
    RoomParticipantClaims,
    {
      room: callId,
      identity: id("cp", "p"),
      name: "chai_lover",
      canPublishAudio: true,
      canPublishVideo: false,
      canPublishData: false,
      ttlSeconds: 600,
    },
  ],
  ["Block", Block, { accountId: bob }],
  ["Report", Report, { targetAccountId: bob, context: "chat", category: "harassment", messageId }],
  ["StandardPushPayload", StandardPushPayload, { kind: "chat.message", friendshipId }],
  [
    "VoipPushPayload",
    VoipPushPayload,
    { kind: "call.ringing", callId, friendshipId, callerHandle: "chai_lover", ringExpiresAt: later },
  ],
  ["ServerEvent", ServerEvent, { ...env, type: "call.ringing", call }],
];

const PII_KEYS: Record<string, unknown> = {
  ip: "203.0.113.7",
  ipAddress: "203.0.113.7",
  email: "a@b.co",
  phone: "+15555550100",
  realName: "Ali Khan",
  deviceId: "ABCD-1234",
  deviceModel: "iPhone",
  location: "Lahore",
  latitude: 31.5,
  timeZone: "Asia/Karachi",
  metadata: '{"ip":"203.0.113.7"}',
};

describe("every contract", () => {
  it.each(valid)("%s round-trips", (_name, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });

  it.each(valid)("%s rejects unknown keys", (_name, schema, value) => {
    expect(schema.safeParse({ ...value, unexpected: 1 }).success).toBe(false);
  });

  // Extra-key checks only; values inside permitted fields are covered by the field-specific tests below.
  it.each(valid)("%s rejects extra identifying keys (ip, email, phone, device, location)", (_name, schema, value) => {
    for (const [key, piiValue] of Object.entries(PII_KEYS)) {
      expect(schema.safeParse({ ...value, [key]: piiValue }).success, key).toBe(false);
    }
  });
});

describe("no random or anonymous path", () => {
  it("exports nothing for queues, matchmaking, roulette or anonymous chat", () => {
    const forbidden = Object.keys(shared).filter((name) => /queue|match|random|roulette|anonym/i.test(name));
    expect(forbidden).toEqual([]);
  });

  it("has no queue or match event types", () => {
    expect(SERVER_EVENT_TYPES.filter((t) => /queue|match/.test(t))).toEqual([]);
    expect(ServerEvent.safeParse({ ...env, type: "queue.join" }).success).toBe(false);
    expect(ServerEvent.safeParse({ ...env, type: "match.found" }).success).toBe(false);
  });

  it("requires at least one discovery filter", () => {
    expect(DiscoveryQuery.safeParse({}).success).toBe(false);
    expect(DiscoveryQuery.safeParse({ interests: [], languages: [] }).success).toBe(false);
    expect(DiscoveryQuery.parse({ languages: ["ur"] }).limit).toBe(20);
  });
});

describe("registration", () => {
  const ok = valid[0]![2];

  it.each([false, undefined, "true"])("rejects declaredAdult=%s", (declaredAdult) => {
    expect(RegisterRequest.safeParse({ ...ok, declaredAdult }).success).toBe(false);
  });

  it("rejects a JWT-looking or unprefixed session token", () => {
    const res = valid[1]![2];
    expect(RegisterResponse.safeParse({ ...res, sessionToken: jwt }).success).toBe(false);
    expect(RegisterResponse.safeParse({ ...res, sessionToken: "t".repeat(43) }).success).toBe(false);
  });

  it.each(["a@b.co", "+15555550100", "x15555550100", "203.0.113.7", "fe80::1", "ab", "1abc", "Ali Khan"])(
    "handle rejects %s",
    (handle) => {
      expect(DisplayHandle.safeParse(handle).success).toBe(false);
    },
  );
});

describe("friend requests and chat", () => {
  it.each([
    "mail me at ali@example.com",
    "call 0300 123 4567",
    "+92-300-1234567",
    "see https://example.org",
    "www.example.org",
    "1.1.1.1",
    "2001:db8::1",
    "example.org/meet",
    "tel:555/555/0123",
    "\uff11\uff12\uff13\uff14\uff15\uff16\uff17\uff18\uff19\uff10",
    "insta @ali_k",
    "find me on ali.live",
    // review-2 bypasses
    "[::1]",
    "[::abcd:1234]",
    "example.ai",
    "example.de/hello",
    "geo:31.5,74.3",
    // structural cases
    "ping me: signal:alik",
    "my site is ali.photography",
    "we are at 31.5204, 74.3587",
    "31\u00b031'N 74\u00b021'E",
    "fe80::1",
  ])("intro rejects contact details: %s", (intro) => {
    expect(FriendRequestCreate.safeParse({ to: bob, intro }).success).toBe(false);
  });

  it.each([
    "Hi! Love cricket and old Urdu songs.",
    "Big fan of the 1992 world cup team",
    "10:30 pm chats?",
    "Salaam: I like poetry... and chai.",
  ])(
    "intro allows ordinary prose: %s",
    (intro) => {
      expect(FriendRequestCreate.safeParse({ to: bob, intro }).success).toBe(true);
    },
  );

  it.each(["tel-5555550123", "cricket-", "a--b", "Cricket"])("interest slug rejects %s", (slug) => {
    expect(InterestSlug.safeParse(slug).success).toBe(false);
  });

  it("allows contact details in chat between accepted friends (human decision, PROJECT.md)", () => {
    const text = "my email is ali@example.com, call +92 300 1234567";
    expect(SendChatMessage.parse({ friendshipId, text }).text).toBe(text);
    expect(ChatMessage.parse({ ...chatMessage, text }).text).toBe(text);
  });

  it("chat is addressed to a friendship, not an account", () => {
    expect(SendChatMessage.safeParse({ to: bob, text: "hi" }).success).toBe(false);
    expect(SendChatMessage.safeParse({ friendshipId: bob, text: "hi" }).success).toBe(false);
    expect(SendChatMessage.safeParse({ friendshipId, text: "x".repeat(1001) }).success).toBe(false);
  });
});

describe("call consent", () => {
  it("never reveals the friend's toggle unless mutual", () => {
    expect(projectConsentState(friendshipId, false, true)).toEqual({ friendshipId, mine: false, mutual: false });
    expect(projectConsentState(friendshipId, true, false)).toEqual({ friendshipId, mine: true, mutual: false });
    expect(projectConsentState(friendshipId, true, true)).toEqual({ friendshipId, mine: true, mutual: true });
    expect(CallConsentState.safeParse({ friendshipId, mine: true, mutual: false, theirs: true }).success).toBe(
      false,
    );
  });

  it("rejects mutual without my own consent", () => {
    expect(CallConsentState.safeParse({ friendshipId, mine: false, mutual: true }).success).toBe(false);
  });

  it("handles quiet hours that wrap midnight", () => {
    const night = { startUtcMinute: 1200, endUtcMinute: 60 };
    expect(isWithinQuietHours(night, 1300)).toBe(true);
    expect(isWithinQuietHours(night, 30)).toBe(true);
    expect(isWithinQuietHours(night, 600)).toBe(false);
    expect(isWithinQuietHours(null, 600)).toBe(false);
    expect(CallSettings.safeParse({ receiveCalls: true, quietHours: { startUtcMinute: 5, endUtcMinute: 5 } }).success).toBe(
      false,
    );
  });
});

describe("call eligibility", () => {
  const relationship = {
    areFriends: true,
    mutualConsent: true,
    blockedEitherWay: false,
    callerDeclaredAdult: true,
    calleeDeclaredAdult: true,
    eitherSuspended: false,
  };
  const tokenOk: RoomTokenFacts = { ...relationship, requesterIsParticipant: true, callState: "accepted" };
  const ringOk: CallRingFacts = { ...relationship, calleeReceivesCalls: true, calleeInQuietHours: false };

  it("issues a token only for an accepted call between eligible friends", () => {
    expect(roomTokenEligibility(tokenOk)).toEqual({ eligible: true });
  });

  const tokenRefusals: Array<{ override: Partial<RoomTokenFacts>; reason: CallIneligibleReason }> = [
    { override: { requesterIsParticipant: false }, reason: "not_participant" },
    { override: { areFriends: false }, reason: "not_friends" },
    { override: { blockedEitherWay: true }, reason: "blocked" },
    { override: { eitherSuspended: true }, reason: "suspended" },
    { override: { calleeDeclaredAdult: false }, reason: "not_adult" },
    { override: { callerDeclaredAdult: false }, reason: "not_adult" },
    { override: { mutualConsent: false }, reason: "no_mutual_consent" },
    { override: { callState: "ringing" }, reason: "not_accepted" },
    { override: { callState: "declined" }, reason: "not_accepted" },
    { override: { callState: "cancelled" }, reason: "not_accepted" },
    { override: { callState: "ended" }, reason: "not_accepted" },
    { override: { callState: "expired" }, reason: "ring_expired" },
  ];

  it.each(tokenRefusals)("refuses a token when $override", ({ override, reason }) => {
    expect(roomTokenEligibility({ ...tokenOk, ...override })).toEqual({ eligible: false, reason });
  });

  it("rejects incomplete facts instead of defaulting them", () => {
    const missing = Object.fromEntries(Object.entries(tokenOk).filter(([key]) => key !== "mutualConsent"));
    expect(() => roomTokenEligibility(missing as unknown as RoomTokenFacts)).toThrow();
  });

  const ringCases: Array<{ override: Partial<CallRingFacts>; expected: Eligibility }> = [
    { override: {}, expected: { eligible: true } },
    { override: { areFriends: false }, expected: { eligible: false, reason: "not_friends" } },
    { override: { mutualConsent: false }, expected: { eligible: false, reason: "no_mutual_consent" } },
    { override: { blockedEitherWay: true }, expected: { eligible: false, reason: "blocked" } },
    { override: { eitherSuspended: true }, expected: { eligible: false, reason: "suspended" } },
    { override: { callerDeclaredAdult: false }, expected: { eligible: false, reason: "not_adult" } },
    { override: { calleeDeclaredAdult: false }, expected: { eligible: false, reason: "not_adult" } },
    { override: { calleeReceivesCalls: false }, expected: { eligible: false, reason: "receiving_off" } },
    { override: { calleeInQuietHours: true }, expected: { eligible: false, reason: "quiet_hours" } },
  ];

  it.each(ringCases)("ring eligibility with $override", ({ override, expected }) => {
    expect(callRingEligibility({ ...ringOk, ...override })).toEqual(expected);
  });

  it("token response carries no identity metadata", () => {
    const res = valid.find(([n]) => n === "RoomTokenResponse")![2];
    for (const key of ["identity", "accountId", "handle", "name", "attributes", "metadata"]) {
      expect(RoomTokenResponse.safeParse({ ...res, [key]: "x" }).success, key).toBe(false);
    }
  });

  it.each([
    ["ws://lk.example.org", false],
    ["ws://127.0.0.1:7880", false],
    ["https://lk.example.org", false],
    ["wss://lk.example.org/?ip=203.0.113.7", false],
    ["wss://lk.example.org/jane@example.org", false],
    ["wss://lk.example.org/jane@example.org/..", false],
    ["wss://lk.example.org/203.0.113.7/%2e%2e/", false],
    ["wss://lk.example.org/", true],
    ["wss://203.0.113.7", false],
    ["wss://[2001:db8::1]", false],
    ["wss://localhost:7880", false],
  ])("production server URL %s accepted=%s", (serverUrl, accepted) => {
    expect(RoomTokenResponse.safeParse({ token: jwt, serverUrl, expiresAt: later }).success).toBe(accepted);
  });

  it("passes on only the canonical origin", () => {
    const parsed = RoomTokenResponse.parse({ token: jwt, serverUrl: "wss://lk.example.org/", expiresAt: later });
    expect(parsed.serverUrl).toBe("wss://lk.example.org");
  });

  it.each([
    ["ws://127.0.0.1:7880", true],
    ["ws://localhost:7880", true],
    ["ws://[::1]:7880", true],
    ["ws://lk.example.org", false],
    ["ws://192.168.1.20:7880", false],
    ["wss://lk.example.org", true],
  ])("local-dev server URL %s accepted=%s (only with allowLocalDev)", (serverUrl, accepted) => {
    const devSchema = roomTokenResponseSchema({ allowLocalDev: true });
    expect(devSchema.safeParse({ token: jwt, serverUrl, expiresAt: later }).success).toBe(accepted);
  });

  it("malformed server URLs fail validation instead of throwing", () => {
    expect(() => LiveKitServerUrl.safeParse("not-a-url")).not.toThrow();
    expect(LiveKitServerUrl.safeParse("not-a-url").success).toBe(false);
  });

  it("mints a fresh, valid per-call identity every time", () => {
    const first = newOpaqueId("cp");
    const second = newOpaqueId("cp");
    expect(CallParticipantIdentity.safeParse(first).success).toBe(true);
    expect(first).not.toBe(second);
  });

  it("bounds the ring window and only rings live calls", () => {
    expect(Call.safeParse({ ...call, ringExpiresAt: "2026-12-18T00:00:00Z" }).success).toBe(false);
    expect(Call.safeParse({ ...call, ringExpiresAt: ts }).success).toBe(false);
    expect(Call.safeParse({ ...call, callee: alice }).success).toBe(false);
    expect(ringIsLive(Call.parse(call), new Date("2026-12-17T00:00:10Z"))).toBe(true);
    expect(ringIsLive(Call.parse(call), new Date("2026-12-17T00:00:30Z"))).toBe(false);
    expect(ringIsLive({ ...call, state: "cancelled" }, new Date("2026-12-17T00:00:10Z"))).toBe(false);
    expect(ringIsLive(Call.parse(call), new Date("2026-12-16T23:59:59Z"))).toBe(false);
  });

  it("participant claims are audio-only and use a per-call identity, not the account id", () => {
    const claims = valid.find(([n]) => n === "RoomParticipantClaims")![2];
    expect(RoomParticipantClaims.safeParse({ ...claims, identity: alice }).success).toBe(false);
    expect(RoomParticipantClaims.safeParse({ ...claims, canPublishVideo: true }).success).toBe(false);
  });
});

describe("signaling and push", () => {
  const events = [
    { ...env, type: "friend.request.received", request: friendRequest },
    { ...env, type: "friend.request.updated", request: { ...friendRequest, status: "accepted" } },
    { ...env, type: "chat.message", message: chatMessage },
    { ...env, type: "consent.updated", state: { friendshipId, mine: true, mutual: true } },
    { ...env, type: "call.ringing", call },
    { ...env, type: "call.accepted", callId },
    { ...env, type: "call.declined", callId },
    { ...env, type: "call.expired", callId },
    { ...env, type: "call.cancelled", callId },
    { ...env, type: "call.ended", callId, reason: "hangup" },
    { ...env, type: "block.applied", accountId: bob },
    { ...env, type: "error", code: "not_eligible", refEventId: eventId },
  ];

  it.each(events)("$type parses", (event) => {
    expect(ServerEvent.parse(event)).toEqual(event);
  });

  it("fixtures cover every type in the ServerEvent union (derived from the schema)", () => {
    const unionTypes = ServerEvent.options.map((option) => option.shape.type.value).sort();
    expect(events.map((e) => e.type).sort()).toEqual(unionTypes);
    expect([...SERVER_EVENT_TYPES].sort()).toEqual(unionTypes);
  });

  it("call.ringing only carries a call in the ringing state", () => {
    for (const state of ["accepted", "declined", "expired", "cancelled", "ended"]) {
      const event = { ...env, type: "call.ringing", call: { ...call, state } };
      expect(ServerEvent.safeParse(event).success, state).toBe(false);
    }
  });

  it("rejects another protocol version or a missing one", () => {
    expect(ServerEvent.safeParse({ ...events[5], v: 2 }).success).toBe(false);
    const noVersion = Object.fromEntries(Object.entries(events[5]!).filter(([key]) => key !== "v"));
    expect(ServerEvent.safeParse(noVersion).success).toBe(false);
  });

  it("keeps VoIP push for call rings only (complete payloads, only the kind differs)", () => {
    const voip = { kind: "call.ringing", callId, friendshipId, callerHandle: "chai_lover", ringExpiresAt: later };
    expect(VoipPushPayload.safeParse(voip).success).toBe(true);
    for (const kind of ["friend.request.received", "friend.request.accepted", "consent.mutual", "chat.message"]) {
      expect(VoipPushPayload.safeParse({ ...voip, kind }).success, kind).toBe(false);
    }
    expect(StandardPushPayload.safeParse(voip).success).toBe(false);
  });
});
