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
  CALL_RING_TIMEOUT_SECONDS,
  ChatMessage,
  DEFAULT_WARMUP_POLICY,
  friendshipWarmedUp,
  MAX_CALL_RING_TIMEOUT_SECONDS,
  DiscoveryPage,
  DiscoveryQuery,
  DisplayHandle,
  FriendRequest,
  FriendRequestAction,
  FriendRequestAnswer,
  FriendRequestCreate,
  Friendship,
  FriendshipOpener,
  INTRO_PROMPT_IDS,
  INTRO_PROMPTS,
  InterestSlug,
  introUsesSenderProfile,
  renderIntro,
  isWithinQuietHours,
  LiveKitServerUrl,
  roomTokenResponseSchema,
  newOpaqueId,
  CallParticipantIdentity,
  ringIsLive,
  ProfileCard,
  ProfileUpdate,
  projectConsentState,
  RegisterRequest,
  RegisterResponse,
  RenewSessionResponse,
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
  UtcTimestamp,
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
  introPromptId: "shared_interest",
  introInterest: "cricket",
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
  ["RenewSessionResponse", RenewSessionResponse, { expiresAt: later }],
  [
    "ProfileCard",
    ProfileCard,
    { accountId: bob, handle: "Bilal_99", interests: ["cricket"], languages: ["ur", "en"] },
  ],
  ["ProfileCard with a bio", ProfileCard, { accountId: bob, handle: "Bilal_99", interests: [], languages: ["ur"], bio: "Gardener, cricket fan." }],
  ["ProfileUpdate", ProfileUpdate, { interests: ["cricket"], languages: ["ur"] }],
  ["ProfileUpdate that takes the bio away", ProfileUpdate, { interests: [], languages: ["ur"], bio: null }],
  ["DiscoveryQuery", DiscoveryQuery, { interests: ["cricket"], languages: [], limit: 20 }],
  ["DiscoveryPage", DiscoveryPage, { items: [], nextCursor: null }],
  ["FriendRequestCreate", FriendRequestCreate, { to: bob, introPromptId: "hi_connect" }],
  ["FriendRequest", FriendRequest, friendRequest],
  ["FriendRequestAction", FriendRequestAction, { requestId, action: "accept" }],
  ["Friendship", Friendship, { id: friendshipId, friend: bob, friendHandle: "Bilal_99", since: ts }],
  ["FriendshipOpener", FriendshipOpener, { askedBy: alice, introPromptId: "ask_song" }],
  [
    "Friendship with an opener",
    Friendship,
    { id: friendshipId, friend: bob, friendHandle: "Bilal_99", since: ts, opener: { askedBy: bob, introPromptId: "ask_tea" } },
  ],
  ["SendChatMessage", SendChatMessage, { friendshipId, text: "salaam!" }],
  ["ChatMessage", ChatMessage, chatMessage],
  ["CallConsentUpdate", CallConsentUpdate, { friendshipId, enabled: true }],
  ["CallConsentState", CallConsentState, { friendshipId, mine: true, mutual: false, warmedUp: true }],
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
      ttlSeconds: 60,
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

  it("renews with the new expiry only: a token, new or repeated, is rejected", () => {
    expect(Object.keys(RenewSessionResponse.shape)).toEqual(["expiresAt"]);
    expect(RenewSessionResponse.safeParse({ expiresAt: later, sessionToken }).success).toBe(false);
    expect(RenewSessionResponse.safeParse({}).success).toBe(false);
    for (const expiresAt of [sessionToken, "", 0, null, { sessionToken }, "2026-12-25T12:00:00+02:00"]) {
      expect(RenewSessionResponse.safeParse({ expiresAt }).success).toBe(false);
    }
  });

  it.each(["a@b.co", "+15555550100", "x15555550100", "203.0.113.7", "fe80::1", "ab", "1abc", "Ali Khan"])(
    "handle rejects %s",
    (handle) => {
      expect(DisplayHandle.safeParse(handle).success).toBe(false);
    },
  );
});

describe("friend requests and chat", () => {
  it("offers two closed lists of 8-12 short prompts, hellos and questions, with only profile placeholders", () => {
    for (const kind of ["hello", "question"]) {
      const count = INTRO_PROMPT_IDS.filter((id) => INTRO_PROMPTS[id].kind === kind).length;
      expect(count, kind).toBeGreaterThanOrEqual(8);
      expect(count, kind).toBeLessThanOrEqual(12);
    }
    for (const id of INTRO_PROMPT_IDS) {
      const { kind, text, placeholder } = INTRO_PROMPTS[id];
      if (kind === "question") expect(text, id).toMatch(/\?$/);
      expect(text.length, id).toBeLessThanOrEqual(60);
      const placeholders = text.match(/\{[a-z]+\}/g) ?? [];
      expect(placeholders, id).toEqual(placeholder === null ? [] : [`{${placeholder}}`]);
    }
  });

  it("reads a card with a bio of an earlier rule, and writes only one of today's", () => {
    const card = { accountId: bob, handle: "Bilal_99", interests: [], languages: ["ur"], bio: "see example.com" };
    expect(ProfileCard.parse(card)).toEqual(card);
    expect(DiscoveryPage.safeParse({ items: [card], nextCursor: null }).success).toBe(true);
    expect(ProfileUpdate.safeParse({ interests: [], languages: ["ur"], bio: card.bio }).success).toBe(false);
  });

  it("opens a chat only with a question", () => {
    expect(FriendshipOpener.safeParse({ askedBy: alice, introPromptId: "hi_connect" }).success).toBe(false);
    expect(FriendshipOpener.safeParse({ askedBy: alice, introPromptId: "ask_song", introLanguage: "ur" }).success).toBe(false);
    expect(FriendshipOpener.safeParse({ askedBy: alice, introPromptId: "ask_song", text: "hello" }).success).toBe(false);
  });

  it("answers an acceptance, and nothing else, with the new friendship (F-T-055-153)", () => {
    const friendship = { id: friendshipId, friend: alice, friendHandle: "chai_lover", since: ts, opener: { askedBy: alice, introPromptId: "ask_tea" } };
    const hello = { ...friendRequest, status: "accepted" };
    expect(FriendRequestAnswer.safeParse({ ...hello, friendship: { ...friendship, opener: undefined } }).success).toBe(true);
    expect(FriendRequestAnswer.safeParse({ ...hello, friendship }).success).toBe(false);
    const accepted = { ...hello, introPromptId: "ask_tea", introInterest: undefined };
    expect(FriendRequestAnswer.parse({ ...accepted, friendship })).toEqual({ ...accepted, friendship });
    expect(FriendRequestAnswer.safeParse(accepted).success).toBe(false);
    for (const friend of [bob, id("acct", "c")]) expect(FriendRequestAnswer.safeParse({ ...accepted, friendship: { ...friendship, friend } }).success, friend).toBe(false);
    for (const status of ["pending", "declined", "cancelled", "expired"]) {
      expect(FriendRequestAnswer.safeParse({ ...friendRequest, status }).success, status).toBe(true);
      expect(FriendRequestAnswer.safeParse({ ...accepted, status, friendship }).success, status).toBe(false);
    }
    expect(FriendRequestAnswer.safeParse({ ...friendRequest, introInterest: undefined }).success).toBe(false);
    expect(FriendRequestAnswer.safeParse({ ...friendRequest, to: alice }).success).toBe(false);
    expect(FriendRequest.safeParse({ ...friendRequest, to: alice }).success).toBe(false);
    expect(FriendRequestAnswer.safeParse({ ...friendRequest, note: "hello" }).success).toBe(false);
    // The question on top of the chat is the one that the request carried, asked by its sender (F-T-055-236).
    expect(FriendRequestAnswer.safeParse({ ...accepted, friendship: { ...friendship, opener: undefined } }).success).toBe(true);
    expect(FriendRequestAnswer.safeParse({ ...accepted, friendship: { ...friendship, opener: { askedBy: alice, introPromptId: "ask_song" } } }).success).toBe(false);
    expect(FriendRequestAnswer.safeParse({ ...accepted, friendship: { ...friendship, opener: { askedBy: bob, introPromptId: "ask_tea" } } }).success).toBe(false);
    // The request itself, in lists and events, stays without it.
    expect(FriendRequest.safeParse({ ...accepted, friendship }).success).toBe(false);
  });

  it.each(["hey_there", "", "custom", "Hi! I'd like to connect"])("rejects unknown prompt id %j", (introPromptId) => {
    expect(FriendRequestCreate.safeParse({ to: bob, introPromptId }).success).toBe(false);
  });

  it("requires a prompt and has no free-text intro field", () => {
    expect(FriendRequestCreate.safeParse({ to: bob }).success).toBe(false);
    expect(FriendRequestCreate.safeParse({ to: bob, introPromptId: "hi_connect", intro: "hello" }).success).toBe(false);
    expect(FriendRequestCreate.safeParse({ to: bob, introPromptId: "hi_connect", message: "hello" }).success).toBe(false);
  });

  it("no string field of a friend request accepts free text", () => {
    const freeText = ["hello there, call me", "ali@example.com", "+92 300 1234567", "example.org"];
    const create = { to: bob, introPromptId: "practise_language", introLanguage: "ur" };
    const request = { ...friendRequest };
    for (const [base, schema] of [
      [create, FriendRequestCreate],
      [request, FriendRequest],
    ] as const) {
      const stringKeys = Object.keys(base).filter((key) => typeof (base as Record<string, unknown>)[key] === "string");
      expect(stringKeys.length).toBeGreaterThan(0);
      for (const key of stringKeys) {
        for (const text of freeText) {
          expect(schema.safeParse({ ...base, [key]: text }).success, `${key}=${text}`).toBe(false);
        }
      }
    }
  });

  it("requires exactly the placeholder value the prompt needs", () => {
    const ok = { to: bob, introPromptId: "practise_language", introLanguage: "ur" };
    expect(FriendRequestCreate.safeParse(ok).success).toBe(true);
    expect(FriendRequestCreate.safeParse({ to: bob, introPromptId: "practise_language" }).success).toBe(false);
    expect(FriendRequestCreate.safeParse({ ...ok, introInterest: "cricket" }).success).toBe(false);
    expect(FriendRequestCreate.safeParse({ to: bob, introPromptId: "hi_connect", introLanguage: "ur" }).success).toBe(false);
    expect(FriendRequestCreate.safeParse({ to: bob, introPromptId: "shared_interest", introLanguage: "ur" }).success).toBe(
      false,
    );
  });

  it("fills placeholders only from the sender's own profile", () => {
    const sender = { languages: ["ur", "en"], interests: ["cricket"] };
    expect(introUsesSenderProfile({ introPromptId: "practise_language", introLanguage: "ur" }, sender)).toBe(true);
    expect(introUsesSenderProfile({ introPromptId: "practise_language", introLanguage: "fr" }, sender)).toBe(false);
    expect(introUsesSenderProfile({ introPromptId: "shared_interest", introInterest: "cricket" }, sender)).toBe(true);
    expect(introUsesSenderProfile({ introPromptId: "shared_interest", introInterest: "chess" }, sender)).toBe(false);
    expect(introUsesSenderProfile({ introPromptId: "hi_connect" }, sender)).toBe(true);
  });

  it("renders intro text from the catalog only", () => {
    expect(renderIntro({ introPromptId: "practise_language", introLanguage: "ur" })).toBe("Want to practise ur together?");
    expect(renderIntro({ introPromptId: "hi_connect" })).toBe("Hi! I'd like to connect");
  });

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
    const base = { friendshipId, warmedUp: true };
    expect(projectConsentState(friendshipId, false, true, true)).toEqual({ ...base, mine: false, mutual: false });
    expect(projectConsentState(friendshipId, true, false, true)).toEqual({ ...base, mine: true, mutual: false });
    expect(projectConsentState(friendshipId, true, true, true)).toEqual({ ...base, mine: true, mutual: true });
    const state = { ...base, mine: true, mutual: false };
    for (const key of ["theirs", "friendEnabled", "messageCount", "friendMessages"]) {
      expect(CallConsentState.safeParse({ ...state, [key]: true }).success, key).toBe(false);
    }
  });

  it("rejects mutual without my own consent", () => {
    expect(CallConsentState.safeParse({ friendshipId, mine: false, mutual: true, warmedUp: true }).success).toBe(false);
  });

  it("requires warm-up before consent and never hides the warm-up flag", () => {
    expect(projectConsentState(friendshipId, false, false, false)).toEqual({
      friendshipId,
      mine: false,
      mutual: false,
      warmedUp: false,
    });
    // the friend's pre-warm-up toggle (impossible server state) still never shows up
    expect(projectConsentState(friendshipId, false, true, false).mutual).toBe(false);
    expect(() => projectConsentState(friendshipId, true, false, false)).toThrow();
    expect(() => projectConsentState(friendshipId, true, true, false)).toThrow();
    expect(CallConsentState.safeParse({ friendshipId, mine: true, mutual: false, warmedUp: false }).success).toBe(false);
    expect(CallConsentState.safeParse({ friendshipId, mine: false, mutual: false }).success).toBe(false);
  });

  describe("friendshipWarmedUp", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
    const policy = DEFAULT_WARMUP_POLICY;

    it("defaults are 5 messages each or 24 h plus one message each", () => {
      expect(policy).toEqual({ minMessagesEach: 5, minAgeHours: 24 });
    });

    it.each([
      // [fromA, fromB, ageHours, expected]
      [5, 5, 0, true],
      [5, 4, 0, false],
      [4, 5, 0, false],
      [50, 0, 0, false],
      [0, 50, 100, false],
      [1, 1, 24, true],
      [1, 1, 23.999, false],
      [1, 0, 1000, false],
      [0, 0, 1000, false],
      [0, 0, 0, false],
    ])("A=%i B=%i age=%sh -> %s", (fromA, fromB, ageHours, expected) => {
      expect(friendshipWarmedUp({ messagesFromA: fromA, messagesFromB: fromB, friendsSince: hoursAgo(ageHours) }, policy, now)).toBe(
        expected,
      );
    });

    it("exact age boundary is inclusive at the millisecond", () => {
      const since = new Date(now.getTime() - 24 * 3_600_000);
      const facts = { messagesFromA: 1, messagesFromB: 1, friendsSince: since };
      expect(friendshipWarmedUp(facts, policy, now)).toBe(true);
      expect(friendshipWarmedUp(facts, policy, new Date(now.getTime() - 1))).toBe(false);
    });

    it("honours a configured policy and never warms up without a message from each side", () => {
      const small = { minMessagesEach: 1, minAgeHours: 0 };
      expect(friendshipWarmedUp({ messagesFromA: 1, messagesFromB: 1, friendsSince: now }, small, now)).toBe(true);
      expect(friendshipWarmedUp({ messagesFromA: 1, messagesFromB: 0, friendsSince: now }, small, now)).toBe(false);
      const zero = { minMessagesEach: 0, minAgeHours: 0 };
      expect(friendshipWarmedUp({ messagesFromA: 0, messagesFromB: 0, friendsSince: now }, zero, now)).toBe(false);
      expect(friendshipWarmedUp({ messagesFromA: 1, messagesFromB: 1, friendsSince: now }, zero, now)).toBe(true);
    });

    it.each([
      [{ messagesFromA: -1, messagesFromB: 5 }, policy],
      [{ messagesFromA: 1.5, messagesFromB: 5 }, policy],
      [{ messagesFromA: Number.NaN, messagesFromB: 5 }, policy],
      [{ messagesFromA: 5, messagesFromB: 5 }, { minMessagesEach: -1, minAgeHours: 24 }],
      [{ messagesFromA: 5, messagesFromB: 5 }, { minMessagesEach: 5, minAgeHours: Number.POSITIVE_INFINITY }],
    ])("throws on invalid counts or thresholds %#", (counts, badPolicy) => {
      expect(() => friendshipWarmedUp({ ...counts, friendsSince: now }, badPolicy, now)).toThrow(RangeError);
    });

    it("throws on invalid dates", () => {
      const facts = { messagesFromA: 5, messagesFromB: 5, friendsSince: new Date("nope") };
      expect(() => friendshipWarmedUp(facts, policy, now)).toThrow(RangeError);
      expect(() => friendshipWarmedUp({ ...facts, friendsSince: now }, policy, new Date("nope"))).toThrow(RangeError);
    });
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
    warmedUp: true,
  };
  const tokenOk: RoomTokenFacts = { ...relationship, requesterIsParticipant: true, callState: "accepted" };
  const ringOk: CallRingFacts = { ...relationship, calleeReceivesCalls: true, calleeInQuietHours: false };

  it("token eligibility (not minting): exhaustive matrix over every fact and call state", () => {
    const flags = [
      "requesterIsParticipant",
      "areFriends",
      "mutualConsent",
      "callerDeclaredAdult",
      "calleeDeclaredAdult",
      "warmedUp",
    ] as const;
    const states = ["ringing", "accepted", "declined", "expired", "cancelled", "ended"] as const;
    let checked = 0;
    for (let mask = 0; mask < 1 << (flags.length + 2); mask += 1) {
      const facts: RoomTokenFacts = { ...tokenOk };
      flags.forEach((flag, i) => {
        facts[flag] = Boolean(mask & (1 << i));
      });
      facts.blockedEitherWay = Boolean(mask & (1 << flags.length));
      facts.eitherSuspended = Boolean(mask & (1 << (flags.length + 1)));
      for (const callState of states) {
        const allGood =
          flags.every((flag) => facts[flag]) && !facts.blockedEitherWay && !facts.eitherSuspended;
        const expected = allGood && callState === "accepted";
        expect(roomTokenEligibility({ ...facts, callState }).eligible).toBe(expected);
        checked += 1;
      }
    }
    expect(checked).toBe(256 * 6);
  });

  const tokenRefusals: Array<{ override: Partial<RoomTokenFacts>; reason: CallIneligibleReason }> = [
    { override: { requesterIsParticipant: false }, reason: "not_participant" },
    { override: { areFriends: false }, reason: "not_friends" },
    { override: { blockedEitherWay: true }, reason: "blocked" },
    { override: { eitherSuspended: true }, reason: "suspended" },
    { override: { calleeDeclaredAdult: false }, reason: "not_adult" },
    { override: { callerDeclaredAdult: false }, reason: "not_adult" },
    { override: { warmedUp: false }, reason: "not_warmed_up" },
    { override: { warmedUp: false, mutualConsent: false }, reason: "not_warmed_up" },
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
    for (const omitted of ["mutualConsent", "warmedUp"]) {
      const missing = Object.fromEntries(Object.entries(tokenOk).filter(([key]) => key !== omitted));
      expect(() => roomTokenEligibility(missing as unknown as RoomTokenFacts), omitted).toThrow();
      const ringMissing = Object.fromEntries(Object.entries(ringOk).filter(([key]) => key !== omitted));
      expect(() => callRingEligibility(ringMissing as unknown as CallRingFacts), omitted).toThrow();
    }
  });

  const ringCases: Array<{ override: Partial<CallRingFacts>; expected: Eligibility }> = [
    { override: {}, expected: { eligible: true } },
    { override: { areFriends: false }, expected: { eligible: false, reason: "not_friends" } },
    { override: { mutualConsent: false }, expected: { eligible: false, reason: "no_mutual_consent" } },
    { override: { blockedEitherWay: true }, expected: { eligible: false, reason: "blocked" } },
    { override: { eitherSuspended: true }, expected: { eligible: false, reason: "suspended" } },
    { override: { callerDeclaredAdult: false }, expected: { eligible: false, reason: "not_adult" } },
    { override: { calleeDeclaredAdult: false }, expected: { eligible: false, reason: "not_adult" } },
    { override: { warmedUp: false }, expected: { eligible: false, reason: "not_warmed_up" } },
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
    // review-3 cases: localhost family, trailing root dot, malformed labels
    ["wss://localhost.", false],
    ["wss://localhost.:7880/", false],
    ["wss://voice.localhost", false],
    ["wss://.", false],
    ["wss://a..b", false],
    ["wss://lk.example.org.", false],
    ["wss://-bad.example.org", false],
    ["wss://intranet", false],
    ["wss://lk.example.org:7880", true],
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
    ["ws://localhost.:7880", false],
    ["ws://voice.localhost:7880", false],
    ["wss://lk.example.org", true],
  ])("local-dev server URL %s accepted=%s (only with allowLocalDev)", (serverUrl, accepted) => {
    const devSchema = roomTokenResponseSchema({ allowLocalDev: true });
    expect(devSchema.safeParse({ token: jwt, serverUrl, expiresAt: later }).success).toBe(accepted);
  });

  it("malformed server URLs fail validation instead of throwing", () => {
    expect(() => LiveKitServerUrl.safeParse("not-a-url")).not.toThrow();
    expect(LiveKitServerUrl.safeParse("not-a-url").success).toBe(false);
  });

  it("mints valid, distinct per-call identities (1,000 samples; freshness per call is a T-009 server duty)", () => {
    const samples = Array.from({ length: 1000 }, () => newOpaqueId("cp"));
    expect(samples.every((value) => CallParticipantIdentity.safeParse(value).success)).toBe(true);
    expect(new Set(samples).size).toBe(samples.length);
  });

  it("bounds the ring window and only rings live calls", () => {
    expect(Call.safeParse({ ...call, ringExpiresAt: "2026-12-18T00:00:00Z" }).success).toBe(false);
    expect(Call.safeParse({ ...call, ringExpiresAt: ts }).success).toBe(false);
    expect(Call.safeParse({ ...call, callee: alice }).success).toBe(false);
    expect(ringIsLive(Call.parse(call), new Date("2026-12-17T00:00:10Z"))).toBe(true);
    expect(ringIsLive(Call.parse(call), new Date("2026-12-17T00:00:30Z"))).toBe(false);
    expect(ringIsLive({ ...call, state: "cancelled" }, new Date("2026-12-17T00:00:10Z"))).toBe(false);
    expect(ringIsLive(Call.parse(call), new Date("2026-12-16T23:59:59Z"))).toBe(false);
    // millisecond boundaries are exact
    const ms = { ...call, createdAt: "2026-12-17T00:00:00.009Z", ringExpiresAt: "2026-12-17T00:00:30.009Z" };
    expect(ringIsLive(Call.parse(ms), new Date("2026-12-17T00:00:00.008Z"))).toBe(false);
    expect(ringIsLive(Call.parse(ms), new Date("2026-12-17T00:00:00.009Z"))).toBe(true);
    expect(ringIsLive(Call.parse(ms), new Date("2026-12-17T00:00:30.008Z"))).toBe(true);
    expect(ringIsLive(Call.parse(ms), new Date("2026-12-17T00:00:30.009Z"))).toBe(false);
    // windows up to the configurable maximum (120 s) pass, exactly; the 60 s default and short test overrides pass
    expect(Call.safeParse(ms).success).toBe(true);
    expect(Call.safeParse({ ...call, ringExpiresAt: "2026-12-17T00:00:01.000Z" }).success).toBe(true);
    expect(Call.safeParse({ ...call, ringExpiresAt: "2026-12-17T00:01:00.000Z" }).success).toBe(true);
    expect(Call.safeParse({ ...call, ringExpiresAt: "2026-12-17T00:02:00.000Z" }).success).toBe(true);
    expect(Call.safeParse({ ...call, ringExpiresAt: "2026-12-17T00:02:00.001Z" }).success).toBe(false);
  });

  it("ring window default is 60 s and the maximum is 120 s (Amendment 2)", () => {
    expect(CALL_RING_TIMEOUT_SECONDS).toBe(60);
    expect(MAX_CALL_RING_TIMEOUT_SECONDS).toBe(120);
    expect(CALL_RING_TIMEOUT_SECONDS).toBeLessThanOrEqual(MAX_CALL_RING_TIMEOUT_SECONDS);
  });

  // review-5 cases: fractions beyond milliseconds are rejected at parse (Node's Date.parse misreads them)
  it.each([
    ["2026-12-17T00:00:00.0009Z", "2026-12-17T00:00:30.0009000000Z"],
    ["2026-12-17T00:00:00.000900000000Z", "2026-12-17T00:00:30.001900000000Z"],
    ["2026-12-17T00:00:00.000900000000Z", "2026-12-17T00:00:30.000900000000Z"],
  ])("rejects sub-millisecond timestamps (%s, %s)", (createdAt, ringExpiresAt) => {
    expect(UtcTimestamp.safeParse(createdAt).success).toBe(false);
    expect(UtcTimestamp.safeParse(ringExpiresAt).success).toBe(false);
    expect(Call.safeParse({ ...call, createdAt, ringExpiresAt }).success).toBe(false);
  });

  it.each(["2026-12-17T00:00:00Z", "2026-12-17T00:00:00.1Z", "2026-12-17T00:00:00.12Z", "2026-12-17T00:00:00.123Z"])(
    "accepts up to millisecond precision: %s",
    (timestamp) => {
      expect(UtcTimestamp.safeParse(timestamp).success).toBe(true);
    },
  );

  it("participant claims are audio-only and use a per-call identity, not the account id", () => {
    const claims = valid.find(([n]) => n === "RoomParticipantClaims")![2];
    expect(RoomParticipantClaims.safeParse({ ...claims, identity: alice }).success).toBe(false);
    expect(RoomParticipantClaims.safeParse({ ...claims, canPublishVideo: true }).success).toBe(false);
  });

  it("room tokens live at most 60 s (PROJECT.md room-token exception, F-T-011-6)", () => {
    const claims = valid.find(([n]) => n === "RoomParticipantClaims")![2];
    expect(shared.ROOM_TOKEN_TTL_SECONDS).toBe(60);
    for (const ttlSeconds of [1, 60]) {
      expect(RoomParticipantClaims.safeParse({ ...claims, ttlSeconds }).success).toBe(true);
    }
    for (const ttlSeconds of [0, 61, 600]) {
      expect(RoomParticipantClaims.safeParse({ ...claims, ttlSeconds }).success).toBe(false);
    }
  });
});

const receiptPayload = "a".repeat(341);
const receipt = `cr1_${receiptPayload}A`;
const consentProjection = { friendshipId, mine: true, mutual: true, warmedUp: true };
const consentOffer = { ...consentProjection, receipt };

describe("v2 consent offer and confirmation", () => {
  it("accepts canonical receipts with a 60-second TTL", () => {
    expect(shared.CONSENT_RECEIPT_TTL_SECONDS).toBe(60);
    for (const last of "AQgw") {
      const canonical = `cr1_${receiptPayload}${last}`;
      expect(shared.ConsentReceipt.parse(canonical)).toBe(canonical);
    }
    const base64url = `cr1_-${receiptPayload.slice(2)}_A`;
    expect(shared.ConsentReceipt.parse(base64url)).toBe(base64url);
  });

  it.each([
    ["345 characters", `cr1_${receiptPayload.slice(1)}A`],
    ["347 characters", `cr1_a${receiptPayload}A`],
    ["wrong prefix", `cr2_${receiptPayload}A`],
    ["wrong alphabet", `cr1_+${receiptPayload.slice(1)}A`],
    ["padding", `${receipt}==`],
    ["non-canonical final bits", `cr1_${receiptPayload}B`],
  ])("rejects a receipt with %s", (_reason, invalidReceipt) => {
    expect(shared.ConsentReceipt.safeParse(invalidReceipt).success).toBe(false);
    expect(shared.CallConsentOffer.safeParse({ ...consentOffer, receipt: invalidReceipt }).success).toBe(false);
    expect(shared.CallConsentConfirm.safeParse({ receipt: invalidReceipt }).success).toBe(false);
  });

  it("accepts valid offers, including switched-off consent before warm-up", () => {
    expect(shared.CallConsentOffer.parse(consentOffer)).toEqual(consentOffer);
    const off = { ...consentOffer, mine: false, mutual: false, warmedUp: false };
    expect(shared.CallConsentOffer.parse(off)).toEqual(off);
  });

  it.each([
    ["mutual consent without my consent", { mine: false }],
    ["my consent before warm-up", { mutual: false, warmedUp: false }],
    ["a revision", { revision: 1 }],
    ["an undefined revision", { revision: undefined }],
  ])("rejects an offer carrying %s", (_reason, changes) => {
    expect(shared.CallConsentOffer.safeParse({ ...consentOffer, ...changes }).success).toBe(false);
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])("rejects confirmation revision %s", (revision) => {
    expect(shared.CallConsentConfirmed.safeParse({ revision }).success).toBe(false);
  });

  it("accepts positive safe confirmation revisions through the maximum", () => {
    for (const revision of [1, Number.MAX_SAFE_INTEGER]) {
      expect(shared.CallConsentConfirmed.parse({ revision })).toEqual({ revision });
    }
  });

  it("accepts exactly the confirmation error codes", () => {
    const codes = [
      "bad_request", "invalid_request", "unauthorized", "not_found", "conflict",
      "receipt_expired", "rate_limited", "internal", "suspended",
    ];
    expect([...shared.CallConsentConfirmErrorCode.options].sort()).toEqual(codes.sort());
    for (const error of codes) {
      expect(shared.CallConsentConfirmError.parse({ error })).toEqual({ error });
    }
    expect(shared.CallConsentConfirmError.safeParse({ error: "not_warmed_up" }).success).toBe(false);
  });

  it.each([
    ["CallConsentOffer", consentOffer],
    ["CallConsentConfirm", { receipt }],
    ["CallConsentConfirmed", { revision: 1 }],
    ["CallConsentConfirmError", { error: "conflict" }],
  ] as const)("%s is strict and requires every field", (name, example) => {
    const schema = shared[name];
    expect(schema.parse(example)).toEqual(example);
    expect(schema.safeParse({ ...example, extra: true }).success).toBe(false);
    for (const key of Object.keys(example)) {
      const incomplete = Object.fromEntries(Object.entries(example).filter(([field]) => field !== key));
      expect(schema.safeParse(incomplete).success, key).toBe(false);
    }
  });
});

describe("signaling and push", () => {
  const talkRequest = {
    id: id("treq", "t"), kind: "practice", requester: alice, recipient: bob, language: "ur", promptId: "practice_short",
    status: "pending", createdAt: "2026-12-23T10:00:00.000Z", expiresAt: "2026-12-23T10:01:00.000Z",
  };
  const events = [
    { ...env, type: "friend.request.received", request: friendRequest },
    { ...env, type: "friend.request.updated", request: { ...friendRequest, status: "accepted" } },
    { ...env, type: "talk.request.received", request: talkRequest },
    { ...env, type: "talk.request.updated", request: { ...talkRequest, status: "closed" } },
    { ...env, type: "chat.message", message: chatMessage },
    { ...env, type: "consent.updated", state: consentProjection },
    { ...env, type: "call_settings.updated", settings: { receiveCalls: true, quietHours: null, revision: 3 } },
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

  it("v2 has exactly the same event types as v1", () => {
    const v1Types = ServerEvent.options.map((option) => option.shape.type.value).sort();
    const v2Types = shared.ServerEventV2.options.map((option) => option.shape.type.value).sort();
    expect(v2Types).toEqual(v1Types);
    expect(SIGNALING_PROTOCOL_VERSION).toBe(1);
    expect(shared.SIGNALING_PROTOCOL_VERSION_V2).toBe(2);
  });

  it.each(events)("v2 $type keeps the v1 payload except for the consent offer", (event) => {
    const v2 = event.type === "consent.updated"
      ? { v: 2, eventId, type: event.type, offer: consentOffer }
      : { ...event, v: 2 };
    expect(shared.ServerEventV2.parse(v2)).toEqual(v2);
    expect(shared.ServerEventV2.safeParse({ ...v2, v: 1 }).success).toBe(false);
    expect(shared.ServerEventV2.safeParse({ ...v2, extra: true }).success).toBe(false);
    const unversioned = Object.fromEntries(Object.entries(v2).filter(([key]) => key !== "v"));
    expect(shared.ServerEventV2.safeParse(unversioned).success).toBe(false);
    expect(ServerEvent.safeParse(v2).success).toBe(false);
  });

  it("v1 consent carries state and v2 consent carries an offer", () => {
    const event = { eventId, type: "consent.updated" };
    const v1 = { ...event, v: 1, state: consentProjection };
    const v2 = { ...event, v: 2, offer: consentOffer };
    expect(ServerEvent.parse(v1)).toEqual(v1);
    expect(ServerEvent.safeParse({ ...v2, v: 1 }).success).toBe(false);
    expect(shared.ServerEventV2.safeParse({ ...v1, v: 2 }).success).toBe(false);
    expect(shared.ServerEventV2.safeParse({ ...v2, state: consentProjection }).success).toBe(false);
    expect(shared.ServerEventV2.safeParse({ ...v2, offer: { ...consentOffer, revision: 1 } }).success).toBe(false);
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
    const standardKinds = StandardPushPayload.options.map((option) => option.shape.kind.value);
    expect(standardKinds).toContain("call.missed");
    for (const kind of standardKinds) {
      expect(VoipPushPayload.safeParse({ ...voip, kind }).success, kind).toBe(false);
    }
    expect(StandardPushPayload.safeParse(voip).success).toBe(false);
  });
});

describe("resource revision (T-028 slice 1, expand; D-039, D-053, D-093)", () => {
  const consent = { friendshipId, mine: true, mutual: false, warmedUp: true };
  const settings = { receiveCalls: true, quietHours: null };
  const goodRevisions = [1, 2 ** 53 - 1];
  const badRevisions: unknown[] = [0, -1, 1.5, 2 ** 53, "1", null, Number.NaN];

  it("ResourceRevision accepts positive safe integers only", () => {
    for (const r of goodRevisions) expect(shared.ResourceRevision.safeParse(r).success, String(r)).toBe(true);
    for (const r of badRevisions) expect(shared.ResourceRevision.safeParse(r).success, String(r)).toBe(false);
  });

  it("CallConsentState and CallSettingsState take an optional revision with the same rule", () => {
    expect(CallConsentState.safeParse(consent).success).toBe(true);
    expect(shared.CallSettingsState.safeParse(settings).success).toBe(true);
    for (const revision of goodRevisions) {
      expect(CallConsentState.safeParse({ ...consent, revision }).success).toBe(true);
      expect(shared.CallSettingsState.safeParse({ ...settings, revision }).success).toBe(true);
    }
    for (const revision of badRevisions) {
      expect(CallConsentState.safeParse({ ...consent, revision }).success, String(revision)).toBe(false);
      expect(shared.CallSettingsState.safeParse({ ...settings, revision }).success, String(revision)).toBe(false);
    }
  });

  it("both consent refines still hold with a revision", () => {
    expect(CallConsentState.safeParse({ ...consent, mine: false, mutual: true, revision: 1 }).success).toBe(false);
    expect(CallConsentState.safeParse({ ...consent, warmedUp: false, revision: 1 }).success).toBe(false);
  });

  it("unknown keys stay rejected", () => {
    expect(CallConsentState.safeParse({ ...consent, revision: 1, friendRevision: 1 }).success).toBe(false);
    expect(shared.CallSettingsState.safeParse({ ...settings, revision: 1, extra: true }).success).toBe(false);
  });

  it("CallSettingsUpdate (the PUT body) rejects a revision", () => {
    expect(shared.CallSettingsUpdate.safeParse(settings).success).toBe(true);
    expect(shared.CallSettingsUpdate.safeParse({ ...settings, revision: 1 }).success).toBe(false);
  });

  it("projectConsentState copies the revision through, and omits it when none is given", () => {
    expect(shared.projectConsentState(friendshipId, true, false, true, 7)).toEqual({ ...consent, revision: 7 });
    expect(shared.projectConsentState(friendshipId, true, false, true)).toEqual(consent);
    expect(() => shared.projectConsentState(friendshipId, true, false, true, 0)).toThrow();
  });

  it("call_settings.updated is strict and carries CallSettings", () => {
    const event = { ...env, type: "call_settings.updated", settings: { ...settings, revision: 1 } };
    expect(ServerEvent.safeParse(event).success).toBe(true);
    expect(ServerEvent.safeParse({ ...event, extra: 1 }).success).toBe(false);
    expect(ServerEvent.safeParse({ ...event, settings: { ...settings, revision: 0 } }).success).toBe(false);
  });
});

describe("revision fix pass 1 (F-T-028-201, 203, 104)", () => {
  const settings = { receiveCalls: false, quietHours: null };

  it("CallSettings, still the PUT parser in backend and app, rejects a revision until slices 2 and 3 switch", () => {
    expect(CallSettings.safeParse(settings).success).toBe(true);
    expect(CallSettings.safeParse({ ...settings, revision: 7 }).success).toBe(false);
  });

  it("CallSettingsState (replies and the event) takes an optional revision", () => {
    expect(shared.CallSettingsState.safeParse(settings).success).toBe(true);
    expect(shared.CallSettingsState.safeParse({ ...settings, revision: 7 }).success).toBe(true);
    expect(shared.CallSettingsState.safeParse({ ...settings, revision: 0 }).success).toBe(false);
  });

  it("call_settings.updated requires settings and rejects extra nested keys", () => {
    const base = { v: 1, eventId: "evt_" + "a".repeat(22), type: "call_settings.updated" };
    expect(ServerEvent.safeParse(base).success).toBe(false);
    expect(ServerEvent.safeParse({ ...base, settings: { ...settings, revision: 1, extra: 1 } }).success).toBe(false);
    expect(ServerEvent.safeParse({ ...base, settings }).success).toBe(true);
  });

  it("projectConsentState without a revision emits no revision key at all", () => {
    const view = shared.projectConsentState(friendshipId, true, true, true);
    expect(Object.keys(view)).not.toContain("revision");
  });
});
