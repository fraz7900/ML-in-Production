import assert from "node:assert/strict";

import {
  CallId, CallParticipantIdentity, DisplayHandle, RoomParticipantClaims,
  utcMillis, type RoomTokenResponse,
} from "@yaarian/shared";
import { z } from "zod";

import { parsePrivate } from "./e2e-client.js";
import type { MediaPeer } from "./e2e-media.js";

// PROJECT.md limits LiveKit room JWTs to 60 seconds independently of the shared schema.
const maxRoomTokenTtlSeconds = 60;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const protectedHeader = z.strictObject({ alg: z.literal("HS256"), typ: z.literal("JWT").optional() });
const payload = z.strictObject({
  iss: z.string().min(1),
  sub: CallParticipantIdentity,
  name: DisplayHandle,
  nbf: z.int().positive(),
  exp: z.int().positive(),
  video: z.strictObject({
    room: CallId,
    roomJoin: z.literal(true),
    canPublish: z.literal(true),
    canSubscribe: z.literal(true),
    canPublishData: z.literal(false),
    canPublishSources: z.tuple([z.literal("microphone")]),
    canUpdateOwnMetadata: z.literal(false).optional(),
  }),
});

function decode(segment: string): unknown {
  try {
    return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
  } catch {
    throw new Error("invalid LiveKit JWT JSON");
  }
}

export function inspectToken(
  access: RoomTokenResponse,
  callId: CallId,
  handle: DisplayHandle,
  accountIds: readonly string[],
  stableValues: readonly string[] = accountIds,
): MediaPeer {
  const [header, body] = access.token.split(".");
  assert(header && body, "LiveKit JWT is missing a required segment");
  parsePrivate(protectedHeader, decode(header), "LiveKit JWT header");
  const decoded = decode(body);
  assert(accountIds.every((id) => !JSON.stringify(decoded).includes(id)), "LiveKit JWT contains an account ID");
  const claims = parsePrivate(payload, decoded, "LiveKit JWT payload");
  const identity = claims.sub.toLowerCase();
  assert(stableValues.every((value) => {
    const canonical = value.toLowerCase();
    return !identity.includes(canonical) && (!uuid.test(canonical) || !identity.includes(canonical.replaceAll("-", "")));
  }),
    "LiveKit participant identity contains a stable user value");
  const expectedIssuer = process.env.LIVEKIT_API_KEY ?? "devkey";
  assert(claims.iss === expectedIssuer, "LiveKit JWT issuer differs from the configured key");
  assert(claims.video.room === callId, "LiveKit JWT grants access to the wrong room");
  assert(claims.name === handle, "LiveKit participant name differs from the expected handle");
  assert(claims.exp * 1_000 === utcMillis(access.expiresAt), "LiveKit JWT expiry differs from the API response");
  const ttlSeconds = claims.exp - claims.nbf;
  assert(ttlSeconds > 0 && ttlSeconds <= maxRoomTokenTtlSeconds, "invalid LiveKit JWT lifetime");
  const participant = RoomParticipantClaims.parse({
    room: claims.video.room,
    identity: claims.sub,
    name: claims.name,
    canPublishAudio: true,
    canPublishVideo: false,
    canPublishData: claims.video.canPublishData,
    ttlSeconds,
  });
  return { access, identity: participant.identity, name: participant.name };
}
