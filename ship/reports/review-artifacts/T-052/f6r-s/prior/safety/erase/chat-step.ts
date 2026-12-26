// T-052 F3: one step of erasing a permanently ended chat (e6-design section 4).
// NO loop, NO switch, NO caller in src/ yet (F6 wires it up).
// Deletes up to 500 messages in one transaction (1 s statement budget, 250 ms lock timeout);
// when none remain, clears the four opener_* columns and sets friendships.chat_erased_at
// in a single separate statement that recounts (holds the friendship row for one statement and commit).
import type { Pool } from "pg";

import { one, transact } from "../../db.js";
import { endedForGoodAtSql, eraseLineSql } from "./ended.js";

export const CHAT_ERASE_BATCH_SIZE = 500;
export const CHAT_ERASE_BUDGET_MS = 1_000;
export const CHAT_ERASE_LOCK_TIMEOUT_MS = 250;
export const CHAT_ERASE_PAUSE_MS = 20;

export interface ChatStepResult {
  status: "deleted_batch" | "erased" | "not_due" | "messages_remain";
  deleted: number;
  remaining: number;
}

const TX_OPTIONS = { statementTimeoutMs: CHAT_ERASE_BUDGET_MS };

/**
 * Runs one bounded erasing step for a single friendship that ended for good before `erase_line`.
 * Never takes a pair key; a barred person's chat is never selected (`endedForGoodAtSql` excludes `barred_at`).
 */
export async function eraseChatStep(pool: Pool, friendshipId: string): Promise<ChatStepResult> {
  const batch = await transact(pool, async (db) => {
    await db.query(`SET LOCAL lock_timeout = ${CHAT_ERASE_LOCK_TIMEOUT_MS}`);
    const deletedRows = await db.query<{ id: string }>(
      `WITH victim AS (
         SELECT m.id
         FROM messages m
         JOIN friendships f ON f.id = m.friendship_id
         WHERE m.friendship_id = $1
           AND f.chat_erased_at IS NULL
           AND ${endedForGoodAtSql("f")} < ${eraseLineSql}
         ORDER BY m.sent_at, m.id
         LIMIT $2
       )
       DELETE FROM messages m
       USING victim
       WHERE m.id = victim.id
       RETURNING m.id`,
      [friendshipId, CHAT_ERASE_BATCH_SIZE],
    );
    const deleted = deletedRows.rowCount ?? 0;
    if (deleted === 0) return { deleted: 0, remaining: 0 };
    const left = await one<{ c: number }>(
      db,
      `SELECT count(*)::int AS c
       FROM messages m
       JOIN friendships f ON f.id = m.friendship_id
       WHERE m.friendship_id = $1
         AND f.chat_erased_at IS NULL
         AND ${endedForGoodAtSql("f")} < ${eraseLineSql}`,
      [friendshipId],
    );
    return { deleted, remaining: left?.c ?? 0 };
  }, TX_OPTIONS);

  if (batch.deleted > 0) {
    return { status: "deleted_batch", deleted: batch.deleted, remaining: batch.remaining };
  }

  // Final update runs in its own transaction: holds the friendship row only for this statement and its commit (477).
  return transact(pool, async (db) => {
    await db.query(`SET LOCAL lock_timeout = ${CHAT_ERASE_LOCK_TIMEOUT_MS}`);
    const finished = await one<{ id: string }>(
      db,
      `UPDATE friendships f
       SET opener_asked_by = NULL,
           opener_prompt_id = NULL,
           opener_language = NULL,
           opener_interest = NULL,
           chat_erased_at = clock_timestamp()
       WHERE f.id = $1
         AND f.chat_erased_at IS NULL
         AND ${endedForGoodAtSql("f")} < ${eraseLineSql}
         AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.friendship_id = f.id)
       RETURNING f.id`,
      [friendshipId],
    );
    if (finished) return { status: "erased", deleted: 0, remaining: 0 };
    const left = await one<{ c: number }>(
      db,
      `SELECT count(*)::int AS c
       FROM messages m
       JOIN friendships f ON f.id = m.friendship_id
       WHERE m.friendship_id = $1
         AND f.chat_erased_at IS NULL
         AND ${endedForGoodAtSql("f")} < ${eraseLineSql}`,
      [friendshipId],
    );
    const remaining = left?.c ?? 0;
    return remaining > 0
      ? { status: "messages_remain", deleted: 0, remaining }
      : { status: "not_due", deleted: 0, remaining: 0 };
  }, TX_OPTIONS);
}
