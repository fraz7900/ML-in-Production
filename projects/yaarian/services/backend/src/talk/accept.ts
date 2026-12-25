// T-041 S6c1 (design sections 5 and 9): saying yes. A request becomes exactly one call, in one transaction; what follows
// it (the room, the other requests of the two) comes after the COMMIT, and so does the repeat of a yes.
import { talkRequestBindsCall } from "@yaarian/shared";
import type { PoolClient } from "pg";

import type { Session } from "../auth/routes.js";
import { isAcceptingSession } from "../calls/accept-session.js";
import { startPracticeCall } from "../calls/practice-start.js";
import { expireCall, lockCall, prepareRoom, type CallRow } from "../calls/routes.js";
import { lockPairKeys, one } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import { HttpError } from "../http.js";
import { roomDecision } from "../rooms/eligibility.js";
import type { Services } from "../services.js";
import { sweepTalkRequests, tellEnd } from "./end.js";
import { judgeAccept, keptOf, readAccept, stillSignedIn } from "./facts.js";
import { talkUpdated, type TalkRow } from "./view.js";

const notPending = () => new HttpError(409, "conflict");

// The longest each of a yes's two transactions may take, all its waits together: the yes itself, and the repeat that
// reads a stored one. A yes that arrives while the first is being stored runs both, so it can take about twice as long.
// Past the limit: 503, and the app may ask again. Nothing is stored then, unless the time ran out in the COMMIT:
// rarely a 503 hides a stored yes, and the repeat gives the same call. A block or a closing that stands behind a
// waiting yes is stored in time (F-T-041-2071, 2044).
const ACCEPT_BUDGET_MS = 3_000;

// Steps 1 to 3, then 4 to 6 in calls/practice-start.ts. Undefined: the request is accepted already, so this is a repeat.
async function acceptWithinKeys(db: PoolClient, deliver: Deliver, services: Services, id: string, requester: string,
  session: Session): Promise<CallRow | undefined> {
  const me = session.accountId;
  await lockPairKeys(db, [requester, me], "shared");
  const row = await one<TalkRow>(db, "SELECT * FROM talk_requests WHERE id = $1 FOR UPDATE", [id]);
  // An ended request is deleted after a while (S6f): gone since the plain read, it answers like an unknown id.
  if (!row) throw new HttpError(404, "not_found");
  if (row.status === "accepted") return undefined;
  if (row.status !== "pending") throw notPending();
  const accept = { requester, me, tokenHash: session.tokenHash, language: row.language, requestId: id };
  const read = await readAccept(db, accept);
  const bound = talkRequestBindsCall(row, { requestId: id, kind: "practice", caller: requester, callee: me });
  const kept = keptOf(read, bound, services.config);
  const refusal = judgeAccept(read, kept);
  if (refusal === "expired") {
    const ended = await one<TalkRow>(db, `UPDATE talk_requests SET status = 'expired',
      closed_at = GREATEST($2::timestamptz, created_at) WHERE id = $1 RETURNING *`, [id, read.now]);
    tellEnd(deliver, services.delivery, ended!);
    // That end is stored and committed, and the yes is refused.
    throw new HttpError(409, "conflict", true);
  }
  if (refusal) throw new HttpError(refusal.code === "unauthorized" ? 401 : 409, refusal.code, false, refusal.logCode);
  const call = await startPracticeCall(db, services, accept, read.now, kept);
  talkUpdated(deliver, services.delivery, { ...row, status: "accepted", call_id: call.id });
  return call;
}

// The same call while it runs, for the session that accepted. No lock on the request.
async function repeatWithinKeys(db: PoolClient, deliver: Deliver, services: Services, id: string, session: Session) {
  const made = await one<{ id: string }>(db, "SELECT id FROM calls WHERE talk_request_id = $1", [id]);
  const locked = made && await lockCall(db, made.id, session.accountId, true);
  if (!locked) throw notPending();
  // The sign-in as it is after the wait, as the first yes reads it (F-T-041-2087).
  if (!await stillSignedIn(db, session.accountId, session.tokenHash)) throw new HttpError(401, "unauthorized");
  const fresh = await expireCall(db, services, deliver, locked.call, locked.now);
  const allowed = isAcceptingSession(fresh.accept_session_digest, fresh.id, session.tokenHash);
  // The rule of a token: also over, blocked, switched off or barred.
  const decision = await roomDecision(db, services, "token", { call: fresh, friendship: null, accounts: locked.accounts,
    now: locked.now, callState: fresh.state, requesterIsParticipant: true, sessionAllowed: allowed });
  if (!decision.eligible) throw new HttpError(409, "conflict", true, decision.reason);
  return fresh;
}

// One pass of the sweep for these two only, so that their other open requests do not wait for the timer.
async function sweepTwo(services: Services, two: string[]): Promise<void> {
  await sweepTalkRequests(services, two).catch(() => services.warnTalkSweep?.());
}

export async function acceptRequest(services: Services, id: string, session: Session): Promise<CallRow> {
  const { pool } = services;
  const me = session.accountId;
  // The plain check: a held request does not exist for the person asked.
  const plain = await one<{ requester: string; status: string }>(pool,
    "SELECT requester, status FROM talk_requests WHERE id = $1 AND recipient = $2 AND NOT held", [id, me]);
  if (!plain) throw new HttpError(404, "not_found");
  if (plain.status !== "pending" && plain.status !== "accepted") throw notPending();
  const started = plain.status === "pending"
    ? await change(pool, (db, deliver) => acceptWithinKeys(db, deliver, services, id, plain.requester, session),
      ACCEPT_BUDGET_MS)
    : undefined;
  let call = started ?? await change(pool, (db, deliver) => repeatWithinKeys(db, deliver, services, id, session),
    ACCEPT_BUDGET_MS);
  try {
    if (call.state === "accepted" && !call.room_ready_at) call = await prepareRoom(services, call.id);
  } finally {
    // The other requests of the two end even when the room step throws (F-T-041-2088).
    if (started) await sweepTwo(services, [started.caller, started.callee]);
  }
  if ((call.state === "accepted" && !call.room_ready_at) || call.cleanupPending) throw new HttpError(503, "internal");
  return call;
}
