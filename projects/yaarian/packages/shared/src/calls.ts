import { z } from "zod";

import { DisplayHandle, ParticipantIdentity, RoomId } from "./common.js";

/**
 * LiveKit room token: `POST /v1/rooms/token` (authenticated with the session token).
 *
 * The client asks to join a room it was matched into; the server checks the match, mints a
 * short-lived LiveKit JWT and returns only the JWT and the LiveKit server URL.
 */

/** speaker: may publish audio and subscribe. listener: subscribe only. */
export const RoomRole = z.enum(["speaker", "listener"]);
export type RoomRole = z.infer<typeof RoomRole>;

export const ROOM_TOKEN_TTL_MIN_SECONDS = 60;
export const ROOM_TOKEN_TTL_MAX_SECONDS = 3600;
export const ROOM_TOKEN_TTL_DEFAULT_SECONDS = 900;

export const RoomTokenRequest = z.strictObject({
  roomId: RoomId,
  role: RoomRole,
  /** Requested token lifetime; the server may shorten it but never lengthens it. */
  ttlSeconds: z
    .int()
    .min(ROOM_TOKEN_TTL_MIN_SECONDS)
    .max(ROOM_TOKEN_TTL_MAX_SECONDS)
    .default(ROOM_TOKEN_TTL_DEFAULT_SECONDS),
});
export type RoomTokenRequest = z.infer<typeof RoomTokenRequest>;
export type RoomTokenRequestInput = z.input<typeof RoomTokenRequest>;

/** A compact JWS (header.payload.signature), as minted by livekit-server-sdk. */
export const LiveKitJwt = z
  .string()
  .max(4096)
  .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/, "must be a compact JWT");
export type LiveKitJwt = z.infer<typeof LiveKitJwt>;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * LiveKit server URL. `wss:` always; plain `ws:` only for a loopback dev server
 * (infra/docker-compose.yml). No credentials, query or fragment.
 */
export const LiveKitServerUrl = z
  .url({ protocol: /^wss?$/ })
  .max(2048)
  .refine((raw) => {
    const url = new URL(raw);
    if (url.username || url.password || url.search || url.hash) return false;
    return url.protocol === "wss:" || LOOPBACK_HOSTS.has(url.hostname);
  }, "must be wss://, or ws:// on a loopback host, with no credentials, query or fragment");
export type LiveKitServerUrl = z.infer<typeof LiveKitServerUrl>;

/** The response carries ONLY the JWT and the server URL. */
export const RoomTokenResponse = z.strictObject({
  token: LiveKitJwt,
  serverUrl: LiveKitServerUrl,
});
export type RoomTokenResponse = z.infer<typeof RoomTokenResponse>;

/**
 * What the backend is allowed to put into the LiveKit access token's participant fields.
 * The backend MUST build these values with this schema before minting:
 * - identity: a fresh random opaque id (never the install id, session token, IP or device);
 * - name: the random display handle;
 * - no metadata and no attributes at all (strict object: any extra key is rejected), so no IP,
 *   device or location data can ride along.
 */
export const RoomParticipantClaims = z.strictObject({
  identity: ParticipantIdentity,
  name: DisplayHandle,
  roomId: RoomId,
  role: RoomRole,
  ttlSeconds: z.int().min(ROOM_TOKEN_TTL_MIN_SECONDS).max(ROOM_TOKEN_TTL_MAX_SECONDS),
});
export type RoomParticipantClaims = z.infer<typeof RoomParticipantClaims>;
