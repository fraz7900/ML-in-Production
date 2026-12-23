import { ROOM_TOKEN_TTL_SECONDS, roomTokenResponseSchema } from "@yaarian/shared";

import { allowsLoopback, type AppEnvironment } from "../config";

const MS_PER_SECOND = 1000;

/** PROJECT.md room-token exception: a room token lives at most this long (the shared constant, in ms). */
export const MAX_ROOM_TOKEN_LIFETIME_MS = ROOM_TOKEN_TTL_SECONDS * MS_PER_SECOND;

/**
 * The strict room-token response schema for a build, or null when the environment is unknown (fail closed).
 * Staging and production accept only a canonical `wss://` DNS origin; loopback `ws://` is accepted only where
 * `allowsLoopback` says so (development and test). The signaling adapter checks the address again before the room JWT
 * enters the SDK, and also requires `__DEV__` for loopback (D-113, D-241 Q2(a)).
 */
export function roomTokenSchemaFor(environment: AppEnvironment | null) {
  return environment === null ? null : roomTokenResponseSchema({ allowLocalDev: allowsLoopback(environment) });
}

/** At receipt: the token must expire in the future and at most 60 s ahead of the device clock. */
export function roomTokenLifetimeOk(expiresAtMs: number, nowMs: number): boolean {
  const remaining = expiresAtMs - nowMs;
  return remaining > 0 && remaining <= MAX_ROOM_TOKEN_LIFETIME_MS;
}

/** Re-checked immediately before connect, after audio setup: an expired token is dropped without SDK entry. */
export function roomTokenStillValid(expiresAtMs: number, nowMs: number): boolean {
  return expiresAtMs > nowMs;
}
