// T-041 S6b1 and S6b2 (design sections 5, 9 "Locks" and 10): how a request ends without a call. "Not now", cancel, the sweep
// for what has run out or can no longer lead to a call, a block and a closed account. Every end is written once and told
// after the COMMIT.
import type { TalkRequest } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { lockPairKeys, one } from "../db.js";
import { change, type Deliver, type Delivery } from "../delivery.js";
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
  // Deleted since the first read: it had ended long ago (talk/retention.ts).
  if (!row) throw new HttpError(404, "not_found");
  // One statement, begun after the row is locked: the time and the sign-in are those after the wait.
  const at = await one<{ now: string; over: boolean; signedIn: boolean }>(db, AT_SQL, [id, tokenHash, me]);
  if (!at!.signedIn) throw new HttpError(401, "unauthorized");
  if (row.status !== "pending") {
    if (row.status !== status) throw new HttpError(409, "conflict");
    return talkView(row);
  }
  const ended = await one<TalkRow>(db, `UPDATE talk_requests SET status = $2,
    closed_at = GREATEST($3::timestamptz, created_at) WHERE id = $1 RETURNING *`,
  [id, at!.over ? "expired" : status, at!.now]);
  tellEnd(deliver, delivery, ended!);
  // Its time is over: that end is stored and committed, and the action is refused.
  if (at!.over) throw new HttpError(409, "conflict", true);
  return talkView(ended!);
}

// A block and a closing end every open request they meet. They wait for a row that another writes, and take theirs in id
// order, as the create does, so that no two of them can each hold a row that the other wants.
type EndOfAll = "withdrawn_closed" | "withdrawn_staff";
const endOpen = (where: string, status: "withdrawn_block" | EndOfAll) => `WITH open AS (
    SELECT id FROM talk_requests WHERE status = 'pending' AND (${where}) ORDER BY id FOR UPDATE)
  UPDATE talk_requests r SET status = CASE WHEN r.expires_at <= clock_timestamp() THEN 'expired' ELSE '${status}' END,
    closed_at = GREATEST(clock_timestamp(), r.created_at) FROM open WHERE r.id = open.id RETURNING r.*`;
const BETWEEN_SQL = endOpen("(requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1)", "withdrawn_block");
const OF_SQL: Record<EndOfAll, string> = {
  withdrawn_closed: endOpen("requester = $1 OR recipient = $1", "withdrawn_closed"),
  withdrawn_staff: endOpen("requester = $1 OR recipient = $1", "withdrawn_staff"),
};

// A row that the contract refuses costs its own event only: every end is stored, and a block, a closing, the sweep, the
// yes or an action goes on (F-T-041-2027, 2041, 2074).
export function tellEnd(deliver: Deliver, delivery: Delivery, row: TalkRow, closed?: string): void {
  try {
    talkUpdated(deliver, delivery, row, closed);
  } catch {
    delivery.warnEventRefused("talk");
  }
}

/** For a block. The caller holds the pair key exclusive, so no request of the two is being made. */
export async function endTalkRequestsBetween(db: PoolClient, deliver: Deliver, delivery: Delivery, a: string, b: string) {
  for (const row of (await db.query<TalkRow>(BETWEEN_SQL, [a, b])).rows) tellEnd(deliver, delivery, row);
}

/** For a closing or a bar by staff, under the account key exclusive. The account itself is told nothing. */
export async function endTalkRequestsOf(db: PoolClient, deliver: Deliver, delivery: Delivery, id: string,
  status: EndOfAll = "withdrawn_closed") {
  const { rows } = await db.query<TalkRow>(OF_SQL[status], [id]);
  for (const row of rows) tellEnd(deliver, delivery, row, id);
  return rows.map((row) => row.id);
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
      AND ($1::text[] IS NULL OR r.requester = ANY($1) OR r.recipient = ANY($1))
    ORDER BY r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED)
  UPDATE talk_requests r SET status = CASE WHEN due.over THEN 'expired' ELSE 'withdrawn_call' END,
    closed_at = GREATEST((SELECT now FROM t), r.created_at) FROM due WHERE r.id = due.id RETURNING r.*`;

/** Each second for everybody, and right after a yes for its two people (`of`). */
export async function sweepTalkRequests({ pool, delivery }: Services, of?: string[]): Promise<void> {
  await change(pool, async (db, deliver) => {
    for (const row of (await db.query<TalkRow>(SWEEP_SQL, [of ?? null])).rows) tellEnd(deliver, delivery, row);
  });
}
