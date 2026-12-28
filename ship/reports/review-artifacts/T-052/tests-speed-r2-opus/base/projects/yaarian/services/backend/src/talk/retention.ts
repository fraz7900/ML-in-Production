// T-041 S6f (design section 10, D-470): practice requests that led to no call are deleted once they are old.
import type { Pool } from "pg";

// The maintenance pass comes every second. Ten portions are a fraction of that and keep up with far more requests than
// one server takes. What is left over comes in the next pass.
export const DELETE_PORTION = 100;
export const DELETE_PORTIONS_PER_PASS = 10;

// Ended, long enough ago by the database's clock, and never one with a call: an accepted request is left out by its
// state, and one that a call refers to for that reason too, so that the foreign key never refuses a whole portion.
// A row that somebody holds is left for the next pass.
export const DELETE_SQL = `DELETE FROM talk_requests WHERE id IN (SELECT r.id FROM talk_requests r
  WHERE r.status NOT IN ('pending', 'accepted')
    AND r.closed_at <= statement_timestamp() - $1 * interval '1 hour'
    AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.talk_request_id = r.id)
  LIMIT $2 FOR UPDATE OF r SKIP LOCKED)`;

export async function deleteOldTalkRequests(pool: Pool, retentionHours: number): Promise<void> {
  for (let portion = 0; portion < DELETE_PORTIONS_PER_PASS; portion += 1) {
    const { rowCount } = await pool.query(DELETE_SQL, [retentionHours, DELETE_PORTION]);
    if ((rowCount ?? 0) < DELETE_PORTION) return;
  }
}
