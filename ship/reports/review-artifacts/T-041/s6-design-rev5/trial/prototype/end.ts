// TRIAL ONLY (T-041 S6 design, revision 5, section 10). No events: the trial looks at rows and locks.
import type { PoolClient } from "pg";

const CLOSED_AT = "GREATEST(clock_timestamp(), r.created_at)";

// A closing: the account key is held exclusive. Rows in id order, before the call.
export async function endTalkRequestsOf(db: PoolClient, id: string): Promise<void> {
  await db.query(`WITH open AS (
      SELECT id FROM talk_requests WHERE status = 'pending' AND (requester = $1 OR recipient = $1) ORDER BY id FOR UPDATE)
    UPDATE talk_requests r SET status = CASE WHEN r.expires_at <= clock_timestamp() THEN 'expired' ELSE 'withdrawn_closed' END,
      closed_at = ${CLOSED_AT} FROM open WHERE r.id = open.id`, [id]);
}

// A block: the pair key is held exclusive. At most three rows: one shown, and one held in each direction.
export async function endTalkRequestsBetween(db: PoolClient, a: string, b: string): Promise<void> {
  await db.query(`WITH open AS (
      SELECT id FROM talk_requests WHERE status = 'pending'
        AND ((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1)) ORDER BY id FOR UPDATE)
    UPDATE talk_requests r SET status = CASE WHEN r.expires_at <= clock_timestamp() THEN 'expired' ELSE 'withdrawn_block' END,
      closed_at = ${CLOSED_AT} FROM open WHERE r.id = open.id`, [a, b]);
}

// The timer's sweep: one statement, waits for nobody. `people`: only requests of these (after an accept), or null.
export async function sweepTalkRequests(db: PoolClient, people: string[] | null = null): Promise<number> {
  const inCall = (who: string) => `EXISTS (SELECT 1 FROM calls c WHERE c.state = 'accepted' AND ${who} IN (c.caller, c.callee))`;
  const { rowCount } = await db.query(`WITH due AS (
      SELECT r.id, r.expires_at <= clock_timestamp() AS over FROM talk_requests r
      WHERE r.status = 'pending' AND ($1::text[] IS NULL OR r.requester = ANY($1) OR r.recipient = ANY($1)) AND (
        r.expires_at <= clock_timestamp()
        OR ${inCall("r.requester")}
        OR (NOT r.held AND ${inCall("r.recipient")})
        OR EXISTS (SELECT 1 FROM calls c WHERE c.state = 'accepted' AND r.recipient IN (c.caller, c.callee)
          AND c.accepted_at > r.created_at))
      ORDER BY r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED)
    UPDATE talk_requests r SET status = CASE WHEN due.over THEN 'expired' ELSE 'withdrawn_call' END,
      closed_at = ${CLOSED_AT} FROM due WHERE r.id = due.id`, [people]);
  return rowCount ?? 0;
}
