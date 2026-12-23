import type { Pool, PoolClient } from "pg";

import { transact, type Db } from "../db.js";

// T-041 S4c (design t041-s4-rooms.md, section 3): who was in a practice call, and for how long. Only practice calls have
// rows. A row is one connection to one room: an allowed join opens it, LiveKit's leave event closes it, and a row nobody
// closed ends as "unknown", which never counts.

// The record may cost only a short moment (F-T-041-901, 904). A join's own limits let a statement wait for as long as the
// whole join may take, so an allowed person would be removed; and leaves that wait hold the connections the joins need.
const RECORD_LOCK_TIMEOUT_MS = 250;
const RECORD_STATEMENT_TIMEOUT_MS = 500;
const SET_LIMITS = "SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)";
const RECORD_LIMITS = [String(RECORD_LOCK_TIMEOUT_MS), String(RECORD_STATEMENT_TIMEOUT_MS)];
// A leave can still arrive this long after the call's end.
const LEAVE_WAIT_SECONDS = 60;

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

/** The maintenance step for leaves that never came. */
export async function closeUnknownAttendance(db: Db): Promise<void> {
  await db.query(`UPDATE call_attendance a SET left_source = 'unknown', left_at = GREATEST(a.joined_at, c.ended_at)
    FROM calls c
    WHERE c.id = a.call_id AND a.left_at IS NULL AND c.ended_at < clock_timestamp() - $1 * interval '1 second'`,
  [LEAVE_WAIT_SECONDS]);
}
