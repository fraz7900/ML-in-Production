import { createHash, timingSafeEqual } from "node:crypto";

import { CALL_VIEW_HEADER, CALL_VIEW_HEADER_VALUE, CallView, TalkCallView, type Call } from "@yaarian/shared";
import type { FastifyRequest } from "fastify";
import type { Pool } from "pg";

import { markSignedIn } from "../auth/barred.js";
import { authenticate, type Session } from "../auth/routes.js";

// T-014 Backend A (D-112; accept-marker-design.md Part A). Only the digest of the accepting login session is stored,
// and only the REST projection for the authenticated callee ever reveals one bit of it.

const ACCEPT_DOMAIN = "yaarian.call.accept-session.v1";
const BEARER = /^Bearer ([^ ]+)$/i;
const VIEW_HEADER = CALL_VIEW_HEADER.toLowerCase();

/** The authenticated session behind a request (same bearer rule as `viewer`, but it keeps the token hash). */
export function bearerSession(pool: Pool, request: FastifyRequest): Promise<Session> {
  return authenticate(pool, BEARER.exec(request.headers.authorization ?? "")?.[1])
    .then((session) => markSignedIn(request, session));
}

/** SHA-256 over an unambiguous (JSON array) encoding of a fixed domain, the call and the session's token hash. */
export function acceptDigest(callId: string, tokenHash: string): string {
  return createHash("sha256").update(JSON.stringify([ACCEPT_DOMAIN, callId, tokenHash])).digest("hex");
}

export function isAcceptingSession(stored: string | null, callId: string, tokenHash: string): boolean {
  if (stored === null) return false;
  const [expected, actual] = [Buffer.from(acceptDigest(callId, tokenHash)), Buffer.from(stored)];
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** True only for the exact header value, independent of viewer or device (fixed capability, never per account). */
export function wantsCallView(request: FastifyRequest): boolean {
  return request.headers[VIEW_HEADER] === CALL_VIEW_HEADER_VALUE;
}

interface ViewRow {
  id: string;
  caller: string;
  callee: string;
  state: Call["state"];
  accept_session_digest: string | null;
}

/**
 * Adds `acceptedByThisSession` to an already validated `Call` or `TalkCallView` for a requester that asked for the view.
 * The server, not the schema, enforces the viewer rule: callee winner true, callee other session or unknown winner false,
 * caller false, any other state absent.
 */
export function withMarker<C extends Call | TalkCallView>(
  call: C, row: ViewRow, session: Session, requested: boolean,
): C | CallView | TalkCallView {
  if (!requested || row.state !== "accepted") return call;
  const acceptedByThisSession = row.callee === session.accountId &&
    isAcceptingSession(row.accept_session_digest, row.id, session.tokenHash);
  if ("kind" in call && call.kind === "practice") return TalkCallView.parse({ ...call, acceptedByThisSession });
  return CallView.parse({ ...call, acceptedByThisSession });
}
