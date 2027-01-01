// T-051 H12a: an app that is too old (`access.ts`, second half). The answer is given before the sign-in, the database and
// the rate limits, and the version is compared and then forgotten.
import { CLIENT_VERSION_HEADER, ClientVersion } from "@yaarian/shared";
import type { FastifyReply, FastifyRequest } from "fastify";

import { HttpError } from "./http.js";

/**
 * What an app that is too old may still do: protect a person, end something, keep what is there. Every other route under a
 * version (`/v1/`, `/v2/`, ...) is refused, a new one too. Some of these can also start something (`accept`, a switch
 * turned on): the body is not read for this, because a refused "End" would be worse.
 */
export const OPEN_TO_OLD_APPS: ReadonlySet<string> = new Set([
  "POST /v1/blocks",
  "DELETE /v1/friendships/:id",
  "POST /v1/reports",
  // The reads that lead there, also after a new start of the app (F-T-051-61).
  "GET /v1/me/profile",
  "GET /v1/me/call-settings",
  "GET /v1/me/practice",
  "GET /v1/friendships",
  "GET /v1/friendships/:id/messages",
  "GET /v1/friendships/:id/call-consent",
  "GET /v2/friendships/:id/call-consent",
  "GET /v1/friend-requests",
  "GET /v1/talk-requests",
  "GET /v1/talk-requests/:id",
  "GET /v1/profiles/:accountId",
  // Everything that a running call needs. Not `POST /v1/calls`, which starts one.
  "GET /v1/calls/:callId",
  "POST /v1/calls/:callId/actions",
  "POST /v1/calls/:callId/token",
  "POST /v1/friend-requests/:id/actions",
  "POST /v1/talk-requests/:id/actions",
  // Every write of a call consent. The v3 read also gives what a v3 write needs: the era and the writer's high.
  "PUT /v1/friendships/:id/call-consent",
  "PUT /v2/friendships/:id/call-consent",
  "POST /v2/friendships/:id/call-consent/confirm",
  "GET /v3/friendships/:id/call-consent",
  "PUT /v3/friendships/:id/call-consent",
  "POST /v3/friendships/:id/call-consent/confirm",
  "PUT /v1/me/call-settings",
  "PUT /v1/me/practice",
  "POST /v1/session/renew",
  "DELETE /v1/session",
  // Deleting one's own account (T-052), and the status that goes with it.
  "DELETE /v1/account",
  "GET /v1/account/status",
  // The WebSocket does not carry the version.
  "GET /v1/events",
]);

const VERSIONED = /^\/v\d+\//;

/** Part by part, as numbers. Anything that is not one version, also a header sent twice, is too old. */
export function isTooOld(said: string | string[] | undefined, lowest: ClientVersion): boolean {
  const version = ClientVersion.safeParse(said);
  if (!version.success) return true;
  const least = lowest.split(".").map(Number);
  const parts = version.data.split(".").map(Number);
  const first = parts.findIndex((part, index) => part !== least[index]);
  return first !== -1 && parts[first]! < least[first]!;
}

function refusable(request: FastifyRequest): boolean {
  const route = request.routeOptions.url;
  if (request.is404 || route === undefined || !VERSIONED.test(route)) return false;
  return !OPEN_TO_OLD_APPS.has(`${request.method} ${route}`);
}

/**
 * The `onSend` hook. The answer of such a route depends on the version that was said, so no cache on the way keeps it,
 * with a minimum set or not: an answer kept from before would outlive a new one (F-T-051-237).
 */
export async function markVersionDependent(request: FastifyRequest, reply: FastifyReply, payload: unknown): Promise<unknown> {
  if (!refusable(request)) return payload;
  const vary = reply.getHeader("vary");
  reply.header("vary", vary ? `${String(vary)}, ${CLIENT_VERSION_HEADER}` : CLIENT_VERSION_HEADER);
  if (!reply.getHeader("cache-control")) reply.header("cache-control", "no-store");
  return payload;
}

/** The `onRequest` hook. A path that the server does not have stays 404. */
export function refuseOldApps(lowest: ClientVersion) {
  return async (request: FastifyRequest): Promise<void> => {
    if (!refusable(request)) return;
    if (isTooOld(request.headers[CLIENT_VERSION_HEADER.toLowerCase()], lowest)) throw new HttpError(403, "client_too_old");
  };
}
