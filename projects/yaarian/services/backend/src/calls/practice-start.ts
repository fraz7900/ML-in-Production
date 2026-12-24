// T-041 S6c1 (design section 9, steps 4 to 6): a request that may be accepted becomes its one call. Whatever is thrown here
// rolls all of it back, so that the request is open again.
import { newOpaqueId } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { one } from "../db.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";
import { judgeAccept, readAccept, type Accept, type Kept } from "../talk/facts.js";
import { acceptDigest } from "./accept-session.js";
import type { PracticeCallRow } from "./routes.js";

export async function startPracticeCall(db: PoolClient, { config }: Services, accept: Accept, at: string, kept: Kept) {
  // The time of the facts is the one time of the request and of the call: nothing here asks for it again.
  await db.query("UPDATE talk_requests SET status = 'accepted', closed_at = GREATEST($2::timestamptz, created_at) WHERE id = $1",
    [accept.requestId, at]);
  const callId = newOpaqueId("call");
  const call = await one<PracticeCallRow>(db, `INSERT INTO calls (id, kind, talk_request_id, caller, callee, state,
      created_at, accepted_at, planned_end_at, accept_session_digest)
    VALUES ($1, 'practice', $2, $3, $4, 'accepted', $5::timestamptz, $5::timestamptz,
      $5::timestamptz + $6 * interval '1 minute', $7) ON CONFLICT DO NOTHING RETURNING *`,
  [callId, accept.requestId, accept.requester, accept.me, at, config.PRACTICE_CALL_MINUTES,
    acceptDigest(callId, accept.tokenHash)]);
  // The insert may have waited. It met another live call of one of the two, or what was true of them may be so no longer.
  const again = await readAccept(db, accept, callId);
  const refusal = judgeAccept(again, kept);
  if (refusal && refusal !== "expired") throw new HttpError(refusal.code === "unauthorized" ? 401 : 409,
    refusal.code, false, refusal.logCode);
  if (!call) throw new HttpError(409, again.inLiveCall ? "conflict" : "not_available", false, "busy");
  return call;
}
