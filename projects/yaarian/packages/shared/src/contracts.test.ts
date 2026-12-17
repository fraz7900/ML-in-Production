import { describe, expect, it } from "vitest";

import {
  AnonymousAuthRequest,
  AnonymousAuthResponse,
  ClientSignalingEvent,
  DisplayHandle,
  ParticipantIdentity,
  RoomParticipantClaims,
  RoomTokenRequest,
  RoomTokenResponse,
  SIGNALING_EVENT_TYPES,
  SIGNALING_PROTOCOL_VERSION,
  ServerSignalingEvent,
} from "./index.js";

// Low-entropy fixtures on purpose (detect-secrets runs over the repo).
const body = (ch: string) => ch.repeat(22);
const roomId = `room_${body("r")}`;
const matchId = `match_${body("m")}`;
const eventId = `evt_${body("e")}`;
const identity = `p_${body("p")}`;
const handle = "quiet-otter-4821";
const sessionToken = `wk1_${"s".repeat(43)}`;
const jwt = "aaaa.bbbb.cccc";
const installId = "123e4567-e89b-42d3-a456-426614174000";
const env = { v: SIGNALING_PROTOCOL_VERSION, eventId };

describe("anonymous auth", () => {
  it("accepts an install id and a client version only", () => {
    expect(AnonymousAuthRequest.parse({ installId, clientVersion: "1.0.0" })).toEqual({
      installId,
      clientVersion: "1.0.0",
    });
  });

  it.each([
    { email: "a@b.co" },
    { phone: "+15555550100" },
    { ip: "203.0.113.7" },
    { deviceModel: "Pixel" },
    { location: "Lahore" },
  ])("rejects extra identifying field %o", (extra) => {
    expect(AnonymousAuthRequest.safeParse({ installId, clientVersion: "1.0.0", ...extra }).success).toBe(
      false,
    );
  });

  it("rejects a non-v4 install id and a version carrying platform data", () => {
    expect(AnonymousAuthRequest.safeParse({ installId: "not-a-uuid", clientVersion: "1.0.0" }).success).toBe(
      false,
    );
    expect(AnonymousAuthRequest.safeParse({ installId, clientVersion: "1.0.0-ios17-iPhone15" }).success).toBe(
      false,
    );
  });

  it("returns an opaque token, an expiry and a random handle only", () => {
    const ok = { sessionToken, expiresAt: "2026-12-17T00:00:00Z", handle };
    expect(AnonymousAuthResponse.parse(ok)).toEqual(ok);
    expect(AnonymousAuthResponse.safeParse({ ...ok, email: "a@b.co" }).success).toBe(false);
    expect(AnonymousAuthResponse.safeParse({ ...ok, sessionToken: jwt }).success).toBe(false);
  });
});

describe("display handle and identity", () => {
  it.each(["a@b.co", "+15555550100", "203.0.113.7", "Lahore, PK", "quiet-otter-15555550100", "fe80::1"])(
    "handle rejects %s",
    (value) => {
      expect(DisplayHandle.safeParse(value).success).toBe(false);
    },
  );

  it.each([installId, "203.0.113.7", "p_short", `p_${"x".repeat(21)}`])("identity rejects %s", (value) => {
    expect(ParticipantIdentity.safeParse(value).success).toBe(false);
  });
});

describe("room token", () => {
  it("defaults the TTL and bounds it", () => {
    expect(RoomTokenRequest.parse({ roomId, role: "speaker" }).ttlSeconds).toBe(900);
    expect(RoomTokenRequest.safeParse({ roomId, role: "speaker", ttlSeconds: 86_400 }).success).toBe(false);
    expect(RoomTokenRequest.safeParse({ roomId, role: "admin" }).success).toBe(false);
  });

  it("response carries only the JWT and server URL", () => {
    const ok = { token: jwt, serverUrl: "wss://livekit.example.org" };
    expect(RoomTokenResponse.parse(ok)).toEqual(ok);
    expect(RoomTokenResponse.safeParse({ ...ok, identity }).success).toBe(false);
    expect(RoomTokenResponse.safeParse({ ...ok, clientIp: "203.0.113.7" }).success).toBe(false);
  });

  it.each([
    ["ws://livekit.example.org", false],
    ["ws://127.0.0.1:7880", true],
    ["ws://localhost:7880", true],
    ["https://livekit.example.org", false],
    ["wss://user:pw@livekit.example.org", false], // pragma: allowlist secret (fake creds; must be rejected)
    ["wss://livekit.example.org/?ip=203.0.113.7", false],
  ])("server URL %s accepted=%s", (serverUrl, accepted) => {
    expect(RoomTokenResponse.safeParse({ token: jwt, serverUrl }).success).toBe(accepted);
  });

  it("participant claims have no metadata or attributes", () => {
    const ok = { identity, name: handle, roomId, role: "speaker", ttlSeconds: 900 };
    expect(RoomParticipantClaims.parse(ok)).toEqual(ok);
    expect(RoomParticipantClaims.safeParse({ ...ok, metadata: '{"ip":"203.0.113.7"}' }).success).toBe(false);
    expect(RoomParticipantClaims.safeParse({ ...ok, attributes: { city: "Lahore" } }).success).toBe(false);
  });
});

describe("signaling", () => {
  const client = [
    { ...env, type: "queue.join" },
    { ...env, type: "queue.leave" },
    { ...env, type: "match.accepted", matchId },
    { ...env, type: "match.declined", matchId },
    { ...env, type: "call.ended", roomId, reason: "hangup" },
  ];
  const server = [
    { ...env, type: "match.found", matchId, peerHandle: handle, acceptBy: "2026-12-17T00:00:10Z" },
    { ...env, type: "match.accepted", matchId, roomId },
    { ...env, type: "match.declined", matchId, reason: "timeout" },
    { ...env, type: "call.ended", roomId, reason: "peer_left" },
    { ...env, type: "error", code: "invalid_event", message: "bad frame", refEventId: eventId },
  ];

  it.each(client)("client event $type parses", (event) => {
    expect(ClientSignalingEvent.parse(event)).toEqual(event);
  });

  it.each(server)("server event $type parses", (event) => {
    expect(ServerSignalingEvent.parse(event)).toEqual(event);
  });

  it("covers every listed event type across the two directions", () => {
    const seen = new Set([...client, ...server].map((e) => e.type));
    expect([...seen].sort()).toEqual([...SIGNALING_EVENT_TYPES].sort());
  });

  it("rejects another protocol version, a missing version and unknown fields", () => {
    expect(ClientSignalingEvent.safeParse({ ...env, v: 2, type: "queue.join" }).success).toBe(false);
    expect(ClientSignalingEvent.safeParse({ eventId, type: "queue.join" }).success).toBe(false);
    expect(ClientSignalingEvent.safeParse({ ...env, type: "queue.join", ip: "203.0.113.7" }).success).toBe(
      false,
    );
    expect(
      ServerSignalingEvent.safeParse({ ...server[0], peerIdentity: identity, peerIp: "203.0.113.7" }).success,
    ).toBe(false);
  });

  it("does not let a client send server-only events", () => {
    expect(ClientSignalingEvent.safeParse(server[0]).success).toBe(false);
    expect(ClientSignalingEvent.safeParse(server[4]).success).toBe(false);
    expect(ClientSignalingEvent.safeParse({ ...env, type: "match.accepted", matchId, roomId }).success).toBe(
      false,
    );
  });
});
