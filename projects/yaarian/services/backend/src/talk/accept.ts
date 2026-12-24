// T-041 S6c1a (design sections 5 and 9): saying yes, one call in one transaction; the room comes after the COMMIT.
import { talkRequestBindsCall } from "@yaarian/shared";
import type { PoolClient } from "pg";

import type { Session } from "../auth/routes.js";
import { startPracticeCall } from "../calls/practice-start.js";
import { prepareRoom, type CallRow } from "../calls/routes.js";
import { lockPairKeys, one } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";
import { judgeAccept, keptOf, readAccept } from "./facts.js";
import { talkUpdated, type TalkRow } from "./view.js";

const notPending = () => new HttpError(409, "conflict");

// Steps 1 to 3, then 4 to 6 in calls/practice-start.ts.
async function acceptWithinKeys(db: PoolClient, deliver: Deliver, services: Services, id: string, requester: string,
  session: Session): Promise<CallRow> {
  const me = session.accountId;
  await lockPairKeys(db, [requester, me], "shared");
  const row = (await one<TalkRow>(db, "SELECT * FROM talk_requests WHERE id = $1 FOR UPDATE", [id]))!;
  if (row.status !== "pending") throw notPending();
  const accept = { requester, me, tokenHash: session.tokenHash, language: row.language, requestId: id };
  const read = await readAccept(db, accept);
  const bound = talkRequestBindsCall(row, { requestId: id, kind: "practice", caller: requester, callee: me });
  const kept = keptOf(read, bound, services.config);
  const refusal = judgeAccept(read, kept);
  if (refusal === "expired") {
    const ended = await one<TalkRow>(db, `UPDATE talk_requests SET status = 'expired',
      closed_at = GREATEST($2::timestamptz, created_at) WHERE id = $1 RETURNING *`, [id, read.now]);
    talkUpdated(deliver, services.delivery, ended!);
    // That end is stored and committed, and the yes is refused.
    throw new HttpError(409, "conflict", true);
  }
  if (refusal) throw new HttpError(refusal.code === "unauthorized" ? 401 : 409, refusal.code, false, refusal.logCode);
  const call = await startPracticeCall(db, services, accept, read.now, kept);
  talkUpdated(deliver, services.delivery, { ...row, status: "accepted", call_id: call.id });
  return call;
}

export async function acceptRequest(services: Services, id: string, session: Session): Promise<CallRow> {
  const { pool } = services;
  // The plain check: a held request does not exist for the person asked.
  const plain = await one<{ requester: string; status: string }>(pool,
    "SELECT requester, status FROM talk_requests WHERE id = $1 AND recipient = $2 AND NOT held", [id, session.accountId]);
  if (!plain) throw new HttpError(404, "not_found");
  if (plain.status !== "pending") throw notPending();
  let call = await change(pool, (db, deliver) => acceptWithinKeys(db, deliver, services, id, plain.requester, session));
  if (!call.room_ready_at) call = await prepareRoom(services, call.id);
  if (call.state === "accepted" && !call.room_ready_at) throw new HttpError(503, "internal");
  return call;
}
