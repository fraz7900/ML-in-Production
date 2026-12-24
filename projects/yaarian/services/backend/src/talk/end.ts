// T-041 S6b1 (design sections 5, 9 "Locks" and 10): how a request ends without a call. "Not now", cancel, and the sweep
// for what has run out or can no longer lead to a call. Every end is written once and told after the COMMIT.
import type { TalkRequest } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { lockPairKeys, one } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";
import { talkUpdated, talkView, type TalkRow } from "./view.js";

// Who may take each action, and the status it stores. A held request does not exist for the person asked.
const ENDS = {
  decline: { mine: "recipient = $2 AND NOT held", status: "declined" },
  cancel: { mine: "requester = $2", status: "cancelled" },
} as const;

export interface TalkAction {
  id: string;
  action: keyof typeof ENDS;
  me: string;
  tokenHash: string;
}

// `signedIn` as the create reads it: a session of mine that has not run out, of an account that is still active.
const AT_SQL = `WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now)
  SELECT t.now::text AS now, r.expires_at <= t.now AS over,
    EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.id = s.account_id
      WHERE s.token_hash = $2 AND s.account_id = $3 AND s.expires_at > t.now AND a.status = 'active') AS "signedIn"
  FROM t, talk_requests r WHERE r.id = $1`;

/** The account keys, the pair key shared, then the one row. No talk key: nothing here adds to a count. */
export async function endTalkRequest(db: PoolClient, deliver: Deliver, { delivery }: Services,
  { id, action, me, tokenHash }: TalkAction): Promise<TalkRequest> {
  const { mine, status } = ENDS[action];
  // Who the two are never changes, nor whether it is held, so this read needs no lock.
  const two = await one<{ requester: string; recipient: string }>(db,
    `SELECT requester, recipient FROM talk_requests WHERE id = $1 AND ${mine}`, [id, me]);
  if (!two) throw new HttpError(404, "not_found");
  await lockPairKeys(db, [two.requester, two.recipient], "shared");
  const row = await one<TalkRow>(db, "SELECT * FROM talk_requests WHERE id = $1 FOR UPDATE", [id]);
  // One statement, begun after the row is locked: the time and the sign-in are those after the wait.
  const at = await one<{ now: string; over: boolean; signedIn: boolean }>(db, AT_SQL, [id, tokenHash, me]);
  if (!at!.signedIn) throw new HttpError(401, "unauthorized");
  if (row!.status !== "pending") {
    if (row!.status !== status) throw new HttpError(409, "conflict");
    return talkView(row!);
  }
  const ended = await one<TalkRow>(db, `UPDATE talk_requests SET status = $2,
    closed_at = GREATEST($3::timestamptz, created_at) WHERE id = $1 RETURNING *`,
  [id, at!.over ? "expired" : status, at!.now]);
  talkUpdated(deliver, delivery, ended!);
  // Its time is over: that end is stored and committed, and the action is refused.
  if (at!.over) throw new HttpError(409, "conflict", true);
  return talkView(ended!);
}

// One statement that waits for nobody: a locked row comes again a second later. A request whose time is over is `expired`.
// Else it is `withdrawn_call` if the asker is in an accepted call, or the person asked is: for a held request only in one
// accepted after it was made, so that its end never says that they were in a call when they were asked.
const inCall = (who: string, since = "") =>
  `EXISTS (SELECT 1 FROM calls c WHERE c.state = 'accepted' AND ${who} IN (c.caller, c.callee)${since})`;
const SWEEP_SQL = `WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now),
  due AS (SELECT r.id, r.expires_at <= t.now AS over FROM talk_requests r, t
    WHERE r.status = 'pending' AND (r.expires_at <= t.now
      OR ${inCall("r.requester")}
      OR (NOT r.held AND ${inCall("r.recipient")})
      OR ${inCall("r.recipient", " AND c.accepted_at > r.created_at")})
    ORDER BY r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED)
  UPDATE talk_requests r SET status = CASE WHEN due.over THEN 'expired' ELSE 'withdrawn_call' END,
    closed_at = GREATEST((SELECT now FROM t), r.created_at) FROM due WHERE r.id = due.id RETURNING r.*`;

export async function sweepTalkRequests({ pool, delivery }: Services): Promise<void> {
  await change(pool, async (db, deliver) => {
    for (const row of (await db.query<TalkRow>(SWEEP_SQL)).rows) talkUpdated(deliver, delivery, row);
  });
}
