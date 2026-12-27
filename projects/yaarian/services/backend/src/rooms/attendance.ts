import type { Pool, PoolClient } from "pg";

import { transact } from "../db.js";

// T-041 S4c (design t041-s4-rooms.md, section 3): who was in a practice call, and for how long. Only practice calls have
// rows. A row is one connection to one room: an allowed join opens it, LiveKit's leave event closes it, and a row nobody
// closed ends as "unknown", which never counts.

// The record may cost only a short moment (F-T-041-901, 904, 943). A join's own limits let a statement wait for as long as
// the whole join may take, so an allowed person would be removed; leaves that wait hold the connections the joins need;
// and while the closing pass waits, no next maintenance pass starts, so room clean-up, removal retries, the reconciling of
// accepted calls, expired requests, warm-up and report deletion wait. Friends' rings have their own timer (F-T-041-1681).
const RECORD_LOCK_TIMEOUT_MS = 250;
const RECORD_STATEMENT_TIMEOUT_MS = 500;
const SET_LIMITS = "SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)";
const RECORD_LIMITS = [String(RECORD_LOCK_TIMEOUT_MS), String(RECORD_STATEMENT_TIMEOUT_MS)];
// A join with less of its own time left than this writes no row (F-T-041-941): the person comes first. The row may wait up
// to the statement limit and then has to be rolled back, and what is left after that must still commit the decision.
export const RECORD_NEEDS_JOIN_TIME_MS = 1_000;
// A leave can still arrive this long after the call's end.
const LEAVE_WAIT_SECONDS = 60;
// How many left-open rows one maintenance pass closes (about 0.1 s of work; 2,000 took over a second).
const CLOSING_PASS_ROWS = 200;

export interface Connection { callId: string; roomSid: string; participantSid: string }

/**
 * Inside the join decision's transaction. A row that cannot be written must not undo an allowed join, so it has its own
 * savepoint and its own short limits, and the answer is only whether it was written. The decision has its own limits back
 * afterwards: rolling back to the savepoint restores them, a release keeps what was set inside, so they are put back.
 */
export async function openAttendance(db: PoolClient, join: Connection & { accountId: string }): Promise<boolean> {
  const before = (await db.query<{ lock: string; statement: string }>(
    "SELECT current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement")).rows[0]!;
  await db.query("SAVEPOINT attendance");
  try {
    await db.query(SET_LIMITS, RECORD_LIMITS);
    await db.query(`INSERT INTO call_attendance (call_id, account_id, room_sid, participant_sid, joined_at)
      VALUES ($1, $2, $3, $4, clock_timestamp()) ON CONFLICT (call_id, participant_sid) DO NOTHING`,
    [join.callId, join.accountId, join.roomSid, join.participantSid]);
    await db.query(SET_LIMITS, [before.lock, before.statement]);
    await db.query("RELEASE SAVEPOINT attendance");
    return true;
  } catch {
    await db.query("ROLLBACK TO SAVEPOINT attendance");
    return false;
  }
}

// The leaving time is never after the call's end, or an outage after a hang-up would count as talking. The end is read
// without a lock on the call row: a leave that races the hang-up can be a few milliseconds after it, which does not change
// whether somebody took part. Whoever reads these times later must cap them at `calls.ended_at` (S6).
export async function closeAttendance(pool: Pool, left: Connection): Promise<void> {
  await transact(pool, async (db) => {
    await db.query(SET_LIMITS, RECORD_LIMITS);
    await db.query(`UPDATE call_attendance a SET left_source = 'event',
        left_at = GREATEST(a.joined_at, LEAST(clock_timestamp(), COALESCE(c.ended_at, 'infinity')))
      FROM calls c
      WHERE c.id = a.call_id AND a.call_id = $1 AND a.room_sid = $2 AND a.participant_sid = $3 AND a.left_at IS NULL`,
    [left.callId, left.roomSid, left.participantSid]);
  }, { statementTimeoutMs: RECORD_STATEMENT_TIMEOUT_MS });
}

/**
 * The maintenance step for leaves that never came. A bounded number of rows per pass: one statement for a large backlog
 * would not fit into the short limit, and then no pass would ever close anything. A row that somebody holds is left to a
 * later pass, so it does not hold up the others (F-T-041-922); a row a leave has closed meanwhile stays as it is.
 */
export async function closeUnknownAttendance(pool: Pool): Promise<void> {
  await transact(pool, async (db) => {
    await db.query(SET_LIMITS, RECORD_LIMITS);
    // MATERIALIZED: the rows are picked and locked once, so the limit holds. Only attendance rows are locked.
    await db.query(`WITH due AS MATERIALIZED (
        SELECT o.call_id, o.participant_sid FROM call_attendance o JOIN calls e ON e.id = o.call_id
        WHERE o.left_at IS NULL AND e.ended_at < clock_timestamp() - $1 * interval '1 second'
        LIMIT $2 FOR UPDATE OF o SKIP LOCKED)
      UPDATE call_attendance a SET left_source = 'unknown', left_at = GREATEST(a.joined_at, c.ended_at)
      FROM calls c, due d
      WHERE c.id = a.call_id AND a.call_id = d.call_id AND a.participant_sid = d.participant_sid AND a.left_at IS NULL`,
    [LEAVE_WAIT_SECONDS, CLOSING_PASS_ROWS]);
  }, { statementTimeoutMs: RECORD_STATEMENT_TIMEOUT_MS });
}
