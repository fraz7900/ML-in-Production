// T-053 S1a (F-T-033-207): the app erases its key on our own 401. A suspended or banned person is told so with 403, and
// 401 only says that the sign-in is over: the session is gone or has run out, or the account is closed.
import type { FastifyRequest } from "fastify";
import type { Pool } from "pg";

import { requestLine } from "../admission.js";
import { HttpError } from "../http.js";
import { deadlineAfter } from "./deadline.js";
import { lookupSession, type Session } from "./session-lookup.js";

export const isBarred = ({ status }: Session) => status === "suspended" || status === "banned";

// The second look has a time of its own: a v3 reply is held until its budget is spent, and another may have waited its
// out. It runs on 401 only, which concerns nobody but the person who asks.
const SECOND_LOOK_MS = 1_000;

// Only a request that passed the sign-in is here: nobody learns a status by guessing keys.
const signedIn = new WeakMap<FastifyRequest, { tokenHash: string; line: ReturnType<typeof requestLine> }>();

export function markSignedIn(request: FastifyRequest, session: Session): Session {
  signedIn.set(request, { tokenHash: session.tokenHash, line: requestLine() });
  return session;
}

/**
 * The reply for an error. A 401 found after the sign-in may mean no more than "not active at this moment", so the
 * session is read once more. Where that does not show that the sign-in is over, the app must keep its key: 403, or 503
 * to try again (active again, or not to be read).
 */
export async function secondLook(pool: Pool, request: FastifyRequest, error: unknown): Promise<unknown> {
  const { tokenHash, line } = signedIn.get(request) ?? {};
  // Our own 403 `suspended` after the sign-in ends the key's priority too, without another read (F-T-056-845).
  // With 403 only: under 409 the same word may be about the other person.
  if (error instanceof HttpError && error.status === 403 && error.code === "suspended" && tokenHash) line?.forget(tokenHash);
  if (!(error instanceof HttpError) || error.status !== 401 || tokenHash === undefined) return error;
  try {
    const session = await lookupSession(pool, tokenHash, deadlineAfter(SECOND_LOOK_MS));
    // A refusal here ends the key's priority as one at the sign-in does; a 503 says nothing about the key.
    if (!session || session.status === "closed" || isBarred(session)) line?.forget(tokenHash);
    if (!session || session.status === "closed") return error;
    return isBarred(session) ? new HttpError(403, "suspended") : new HttpError(503, "internal");
  } catch {
    // Not knowing is not "signed out". The 503 is the request's logged error.
    return new HttpError(503, "internal");
  }
}
